import { createRequire } from 'node:module'
import { expect, it, vi } from 'vitest'
const { createConnection } = createRequire(import.meta.url)('../../../electron/workbench/connection.cjs')
const row = (modelId: string, protocol = 'responses') => ({ modelId, protocol, displayName: modelId,
  capabilities: ['text', 'stream'], engines: ['general'] })
const key = 'offline-test-login'
const input = [{ role: 'user', content: '甲' }, { role: 'assistant', content: '乙' }, { role: 'user', content: '丙' }]
async function setup(protocol = 'responses', allowTools = false) {
  const route = row('route', protocol)
  if (allowTools) route.capabilities.push('tools')
  const verified = [route, row('dup'), row('dup'), row('bad/path'), row('denied'),
    { ...row('tools'), engines: ['codex'], capabilities: ['text', 'stream', 'tools'] }]
  const request = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ data:
    ['route', 'unknown', 'dup', 'bad/path', 'tools'].map(id => ({ id, protocol: 'gemini' })) }))
  const data = { active: 'a', tasks: [{ id: 'a', project: 'one' }, { id: 'b', project: 'two' }] }
  const vault = { latest: () => ({ credentialRef: 'ref', persistent: true, mask: '****' }), resolve: () => key,
    workspace: () => ({ read: () => data, write: vi.fn() }) }
  const conn = createConnection({ vault, request, verified })
  const { session } = conn.openWorkspace()
  const { options, accountId } = await conn.textOptions(session)
  expect(options).toEqual([{ modelId: 'route', displayName: 'route', protocol }])
  const job = { accountId, localId: 'turn', model: 'route', input }
  return { conn, job, request, session, data, scope: conn.toolScope(session, 'a') }
}
it('separates trusted workspace routes from classic and expires them on close', async () => {
  const { conn, job, request, session } = await setup()
  await expect(conn.submitAgentText({ ...job, accountId: (await conn.agentAccount()).accountId })).rejects.toThrow('BAD_REQUEST')
  conn.leaveWorkspace(session)
  await expect(conn.submitAgentText(job)).rejects.toThrow('STALE_PROFILE')
  expect(request).toHaveBeenCalledOnce()
})
function events(...frames: object[]) {
  return new Response(frames.map(data => `data: ${JSON.stringify(data)}\n\n`).join(''),
    { headers: { 'Content-Type': 'text/event-stream' } })
}
function authorize(request: Awaited<ReturnType<typeof setup>>['request'], response: Response) {
  request.mockResolvedValueOnce(Response.json({ data: [{ id: 'route' }] })).mockResolvedValueOnce(response)
}

it('keeps opaque Responses continuation and phase within the same tool run, without persisting hidden content', async () => {
  const { conn, job, request, scope } = await setup('responses', true)
  const reasoning = { type: 'reasoning', id: 'rs_local', summary: [{ text: 'hidden' }], encrypted_content: 'opaque' }
  const message = { type: 'message', role: 'assistant', phase: 'commentary', content: [{ type: 'output_text', text: '准备' }] }
  const call = { type: 'function_call', name: 'lookup', call_id: 'a', arguments: '{}' }
  authorize(request, events({ type: 'response.completed', response: { status: 'completed',
    usage: { input_tokens: 5, output_tokens: 2 }, output: [reasoning, message, call] } }))
  authorize(request, stream('responses', []))
  const visible: string[] = []
  const result = await conn.submitAgentText(job, (chunk: string) => visible.push(chunk), { ...config(scope), stream: true })
  const body = JSON.parse(String(request.mock.calls.at(-1)![1].body))
  expect(body.input.slice(-4, -1)).toEqual([
    { type: 'reasoning', summary: [], encrypted_content: 'opaque' }, message, call,
  ])
  expect(result.text).toBe('准备\n完成')
  expect(visible.join('')).toBe(result.text)
  expect(JSON.stringify([visible, result])).not.toMatch(/hidden|opaque/)
  authorize(request, stream('responses', []))
  await conn.submitAgentText({ ...job, localId: 'next' }, undefined, config(scope))
  expect(String(request.mock.calls.at(-1)![1].body)).not.toMatch(/hidden|opaque|rs_local/)
})

it('accepts an omitted args object for a Gemini zero-argument function and preserves the original signed part', async () => {
  const { conn, job, request, scope } = await setup('gemini', true)
  const part = { functionCall: { name: 'lookup' }, thoughtSignature: 'same-turn' }
  authorize(request, events({ candidates: [{ content: { parts: [part] }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 2, totalTokenCount: 3 } }))
  authorize(request, stream('gemini', []))
  const options = config(scope)
  await conn.submitAgentText(job, undefined, options)
  expect(options.execute).toHaveBeenCalledWith(expect.objectContaining({ name: 'lookup', args: {} }), expect.anything())
  const body = JSON.parse(String(request.mock.calls.at(-1)![1].body))
  expect(body.contents.at(-2).parts).toEqual([part])
  expect(body.contents.at(-1).parts[0].functionResponse).not.toHaveProperty('id')
})

const tools = [{ name: 'lookup', description: 'lookup', parameters: { type: 'object' } }]
const config = (scope: AbortSignal) => ({ scope, tools, execute: vi.fn(async ({ id }: { id: string }) => ({ value: id })) })
function stream(protocol: string, ids: string[], incomplete = false, omitUsage = false) {
  const usage = { input_tokens: 5, output_tokens: 2 }
  const frames: object[] = []
  if (protocol === 'messages') {
    frames.push({ type: 'message_start', message: { role: 'assistant', content: [], usage } })
    const blocks = ids.length ? ids.map(id => ({ type: 'tool_use', id, name: 'lookup', input: {} }))
      : [{ type: 'text', text: '完成' }]
    blocks.forEach((content_block, index) => frames.push({ type: 'content_block_start', index, content_block },
      { type: 'content_block_stop', index }))
    frames.push({ type: 'message_delta', usage, delta: { stop_reason: ids.length ? 'tool_use' : 'end_turn' } })
    if (!incomplete) frames.push({ type: 'message_stop' })
  } else if (protocol === 'gemini') {
    const parts = ids.length ? ids.map(id => ({ functionCall: { id, name: 'lookup', args: {} }, thoughtSignature: 'private' }))
      : [{ text: '完' }]
    frames.push({ candidates: [{ content: { parts } }] })
    if (!incomplete) frames.push({ candidates: [{ finishReason: 'STOP', content: { parts: ids.length ? [] : [{ text: '成' }] } }],
      usageMetadata: { promptTokenCount: 5, totalTokenCount: 7 } })
  } else {
    const output = ids.length ? ids.map(call_id => ({ type: 'function_call', name: 'lookup', call_id, arguments: '{}' }))
      : [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '完成' }] }]
    frames.push({ type: 'response.output_item.done', item: output[0] })
    if (!incomplete) frames.push({ type: 'response.completed', response: { status: 'completed', usage, output } })
  }
  const encode = (frame: object) => JSON.stringify(frame, (k, v) =>
    omitUsage && ['usage', 'usageMetadata'].includes(k) ? undefined : v)
  const bytes = new TextEncoder().encode(frames.map(f => `data: ${encode(f)}\r\n\r\n`).join(''))
  return new Response(new ReadableStream({ start(controller) {
    for (const byte of bytes) controller.enqueue(Uint8Array.of(byte))
    controller.close()
  } }), { headers: { 'Content-Type': 'text/event-stream' } })
}

it('requires tools in the verified catalog before posting', async () => {
  const { conn, job, request, scope } = await setup('messages')
  await expect(conn.submitAgentText(job, undefined, config(scope))).rejects.toThrow('BAD_REQUEST')
  expect(request).toHaveBeenCalledOnce()
})
for (const protocol of ['messages', 'gemini', 'responses']) {
  it.each([
    [401, 'UNAUTHORIZED'], [402, 'INSUFFICIENT_BALANCE'], [403, 'FORBIDDEN'],
    [429, 'RATE_LIMITED'], [500, 'AGENT_GATEWAY_ERROR'], [502, 'AGENT_GATEWAY_ERROR'],
    [503, 'AGENT_SERVICE_UNAVAILABLE'], [504, 'AGENT_GATEWAY_ERROR'],
  ] as const)(`${protocol} never retries HTTP %i or dispatches tools`, async (status, code) => {
    const { conn, job, request, scope } = await setup(protocol, true)
    const options = config(scope)
    authorize(request, new Response('private response', { status }))
    await expect(conn.submitAgentText(job, undefined, options)).rejects.toThrow(new RegExp(`^${code}$`))
    expect(options.execute).not.toHaveBeenCalled()
    expect(request.mock.calls.filter(([, init]) => init.method === 'POST')).toHaveLength(1)
  })
  it(`${protocol} separates early termination, malformed data and replay without running a tool`, async () => {
    const { conn, job, request, scope } = await setup(protocol, true)
    const options = config(scope)
    const stopped = protocol === 'messages'
      ? events({ type: 'message_start', message: { role: 'assistant', content: [] } },
        { type: 'message_delta', delta: { stop_reason: 'max_tokens' } })
      : protocol === 'gemini' ? events({ candidates: [{ finishReason: 'MAX_TOKENS' }] })
        : events({ type: 'response.incomplete', response: { status: 'incomplete' } })
    const headers = { 'Content-Type': 'text/event-stream' }
    const malformed = protocol === 'messages'
      ? events({ type: 'message_start', message: { role: 'assistant', content: [] } },
        { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'bad', name: 'lookup', input: {} } },
        { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"id":' } },
        { type: 'content_block_stop', index: 0 })
      : protocol === 'gemini' ? events({ candidates: [{ finishReason: 'STOP', content: { parts: [
        { functionCall: { name: 'lookup', args: '{"id":' } }] } }] })
        : events({ type: 'response.completed', response: { status: 'completed', output: [
          { type: 'function_call', call_id: 'bad', name: 'lookup', arguments: '{"id":' }] } })
    for (const [response, reason] of [
      [stopped, 'AGENT_INCOMPLETE'],
      [malformed, 'BAD_AGENT_RESPONSE'],
      [new Response('data: [DONE]\n\n', { headers }), 'AGENT_INCOMPLETE'],
      [new Response(new ReadableStream({ start(c) { c.error(Error('private server text')) } }), { headers }), 'AGENT_INCOMPLETE'],
      [new Response('data: {"x":\n\n', { headers }), 'BAD_AGENT_RESPONSE'],
      [stream(protocol, ['repeat', 'repeat']), 'BAD_AGENT_RESPONSE'],
    ] as const) {
      authorize(request, response)
      await expect(conn.submitAgentText(job, undefined, options)).rejects.toThrow(new RegExp(`^${reason}$`))
    }
    expect(options.execute).not.toHaveBeenCalled()
    expect(request.mock.calls.filter(([, init]) => init.method === 'POST')).toHaveLength(6)
  })
  it(`${protocol} cancels immediately after the first visible delta without replay`, async () => {
    const { conn, job, request } = await setup(protocol)
    const frames = protocol === 'responses'
      ? [{ type: 'response.output_text.delta', delta: '茶' }]
      : protocol === 'gemini' ? [{ candidates: [{ content: { parts: [{ text: '茶' }] } }] }]
      : [{ type: 'message_start', message: { role: 'assistant', content: [] } },
        { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '茶' } }]
    const cancel = vi.fn()
    const body = new ReadableStream({
      start(controller) {
        for (const frame of frames)
          controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(frame)}\n\n`))
      }, cancel,
    })
    authorize(request, new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }))
    const publish = vi.fn(() => conn.cancelAgentText(job.localId))
    await expect(conn.submitAgentText(job, publish)).rejects.toThrow('AGENT_CANCELLED')
    expect(publish.mock.calls).toEqual([['茶']])
    expect(cancel).toHaveBeenCalledOnce()
    expect(request.mock.calls.filter(([, init]) => init.method === 'POST')).toHaveLength(1)
  })
  it.each([false, true])(`${protocol} pauses when usage is missing, after first round %s`, async afterFirst => {
    const { conn, job, request, scope } = await setup(protocol, true)
    const options = config(scope)
    if (afterFirst) authorize(request, stream(protocol, ['first']))
    authorize(request, stream(protocol, ['next'], false, true))
    await expect(conn.submitAgentText(job, undefined, options)).rejects.toThrow('TOOL_USAGE_UNKNOWN')
    expect(options.execute).toHaveBeenCalledTimes(Number(afterFirst))
    expect(request).toHaveBeenCalledTimes(afterFirst ? 5 : 3)
  })
  it(`${protocol} maintains native order over two tool rounds and split UTF-8`, async () => {
    const { conn, job, request, scope } = await setup(protocol, true)
    for (const ids of [['a', 'b'], ['c'], []]) authorize(request, stream(protocol, ids))
    const publish = vi.fn()
    const options = config(scope)
    let finish!: () => void
    options.execute.mockImplementation(async ({ id }) => {
      if (id === 'a') await new Promise<void>(resolve => { finish = resolve })
      if (id === 'b') finish()
      return { value: id }
    })
    expect(await conn.submitAgentText(job, publish, options)).toEqual({
      text: '完成', inputTokens: 15, outputTokens: 6, toolCalls: 3,
    })
    expect(publish).not.toHaveBeenCalled()
    expect(request).toHaveBeenCalledTimes(7)
    const posts = request.mock.calls.filter(([, init]) => init.method === 'POST')
    expect(new Set(posts.map(([url]) => url)).size).toBe(1)
    const last = JSON.parse(String(posts[2][1].body))
    const results = protocol === 'messages' ? last.messages.flatMap((m: {content:unknown}) => m.content)
      .filter((p: {type:string}) => p.type === 'tool_result').map((p: {content:string}) => JSON.parse(p.content))
      : protocol === 'gemini' ? last.contents.flatMap((m: {parts:unknown[]}) => m.parts)
        .map((p: {functionResponse?:{response:unknown}}) => p.functionResponse?.response).filter(Boolean)
        : last.input.filter((p: {type:string}) => p.type === 'function_call_output').map((p: {output:string}) => JSON.parse(p.output))
    expect(results).toEqual([{ value: 'a' }, { value: 'b' }, { value: 'c' }])
  })
  it.each(['partial', 'replay', 'final', 'finalBatch', 'revoked'])(`${protocol} stops on %s`, async mode => {
    const { conn, job, request, scope } = await setup(protocol, true)
    const options = { ...config(scope), answerOnly: () => mode.startsWith('final') }
    authorize(request, stream(protocol, mode === 'finalBatch' ? ['a', 'b'] : ['a'], mode === 'partial'))
    if (mode === 'replay') authorize(request, stream(protocol, ['a']))
    if (mode === 'revoked') request.mockResolvedValueOnce(Response.json({ data: [] }))
    await expect(conn.submitAgentText(job, undefined, options)).rejects.toThrow(
      mode === 'revoked' ? 'MODEL_UNAVAILABLE' : mode === 'partial' ? 'AGENT_INCOMPLETE' :
        mode === 'replay' ? 'BAD_AGENT_RESPONSE' : 'TOOL_BUDGET')
    expect(options.execute).toHaveBeenCalledTimes(['replay', 'revoked'].includes(mode) ? 1 : 0)
  })
}
it.each(['cancel', 'leave', 'switch', 'project'])('interrupts a pending executor on %s', async mode => {
  const { conn, job, request, session, data, scope } = await setup('messages', true)
  authorize(request, stream('messages', ['a']))
  const execute = vi.fn(async (_call: unknown, signal: AbortSignal) => new Promise(() => {
    expect(signal.aborted).toBe(false)
  }))
  const result = conn.submitAgentText(job, undefined, { tools, execute, scope })
  await vi.waitFor(() => expect(execute).toHaveBeenCalledOnce())
  if (mode === 'cancel') conn.cancelAgentText(job.localId)
  else if (mode === 'leave') conn.leaveWorkspace(session)
  else {
    conn.saveWorkspace(session, data)
    expect(scope.aborted).toBe(false)
    conn.saveWorkspace(session, mode === 'switch' ? { ...data, active: 'b' }
      : { ...data, tasks: [{ id: 'a', project: 'two' }] })
    conn.saveWorkspace(session, data)
    expect(conn.toolScope(session, 'a')).not.toBe(scope)
    expect(scope.aborted).toBe(true)
  }
  await expect(result).rejects.toThrow(mode === 'cancel' ? 'AGENT_CANCELLED' : 'STALE_PROFILE')
  expect(execute.mock.calls[0][1].aborted).toBe(true)
  if (scope.aborted) await expect(conn.submitAgentText(job, undefined, config(scope))).rejects.toThrow('STALE_PROFILE')
  expect(request).toHaveBeenCalledTimes(3)
})
it('sends an authorized Responses alias with alternating text only', async () => {
  const { conn, request, job } = await setup()
  authorize(request, events({ type: 'response.output_text.delta', delta: '好' },
    { type: 'response.completed', response: { status: 'completed', output: [
      { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '好' }] }] } }))
  expect(await conn.submitAgentText(job)).toEqual({ text: '好' })
  const [url, init] = request.mock.calls[2]
  expect(url).toBe('https://vip.aittco.com/v1/responses')
  expect(JSON.parse(String(init.body))).toEqual({ model: 'route', input, stream: true, store: false })
})
const start = { type: 'message_start', message: { role: 'assistant', content: [] } }
const block = { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }
const piece = (text: string) => ({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } })
const end = { type: 'content_block_stop', index: 0 }
const reason = { type: 'message_delta', delta: { stop_reason: 'end_turn' } }
const stop = { type: 'message_stop' }
it('streams Messages text only and requires a complete turn', async () => {
  const { conn, request, job } = await setup('messages')
  authorize(request, events(start, block, piece('春'), { type: 'ping' }, piece('茶'), end, reason, stop))
  const publish = vi.fn()
  expect(await conn.submitAgentText(job, publish)).toEqual({ text: '春茶' })
  expect(publish.mock.calls).toEqual([['春'], ['茶']])
  const [url, init] = request.mock.calls[2]
  expect(url).toBe('https://vip.aittco.com/v1/messages')
  expect(init.headers).toMatchObject({ 'anthropic-version': '2023-06-01', Authorization: 'Bearer ' + key })
  expect(JSON.parse(String(init.body))).toEqual({ model: 'route', messages: input, max_tokens: 4096, stream: true })
})
it.each([
  { name: 'wrong block', data: [{ ...piece('a'), index: 1 }] },
  { name: 'tool', data: [{ ...piece('a'), delta: { type: 'input_json_delta' } }] },
  { name: 'truncated', data: [piece('a'), end, reason] },
  { name: 'limit', data: [piece('a'), end, { ...reason, delta: { stop_reason: 'max_tokens' } }, stop] },
  { name: 'echo', data: [piece(key.slice(0, 3)), piece(key.slice(3)), end, reason, stop] },
])('rejects Messages $name without replay', async ({ data }) => {
  const { conn, request, job } = await setup('messages')
  authorize(request, events(start, block, ...data))
  const publish = vi.fn()
  await expect(conn.submitAgentText(job, publish)).rejects.toThrow('BAD_AGENT_RESPONSE')
  expect(JSON.stringify(publish.mock.calls)).not.toContain(key.slice(0, 3))
  expect(request).toHaveBeenCalledTimes(3)
})
const candidate = (parts: object[], finishReason?: string) => ({ candidates: [{ content: { role: 'model', parts }, finishReason }] })
it('uses Gemini SSE, maps assistant history and hides thought parts', async () => {
  const { conn, request, job } = await setup('gemini')
  authorize(request, events(candidate([{ thought: true, text: key }, { text: '春' }]), candidate([{ text: '茶' }], 'STOP')))
  const publish = vi.fn()
  expect(await conn.submitAgentText(job, publish)).toEqual({ text: '春茶' })
  expect(publish.mock.calls).toEqual([['春'], ['茶']])
  const [url, init] = request.mock.calls[2]
  expect(url).toBe('https://vip.aittco.com/v1beta/models/route:streamGenerateContent?alt=sse')
  expect(JSON.parse(String(init.body))).toEqual({ contents: [
    { role: 'user', parts: [{ text: '甲' }] }, { role: 'model', parts: [{ text: '乙' }] },
    { role: 'user', parts: [{ text: '丙' }] }], generationConfig: { candidateCount: 1 } })
})
it.each([candidate([{ text: 'a' }]), candidate([{ text: 'a' }], 'SAFETY'), candidate([{ functionCall: {} }], 'STOP'),
  candidate([{ thought: true, text: key }], 'STOP'), { promptFeedback: { blockReason: 'SAFETY' } }, { candidates: [{}, {}] },
])('fails closed on incomplete or non-text Gemini output %#', async frame => {
  const { conn, request, job } = await setup('gemini')
  authorize(request, events(frame))
  await expect(conn.submitAgentText(job)).rejects.toThrow('BAD_AGENT_RESPONSE')
  expect(request).toHaveBeenCalledTimes(3)
})
it.each(['messages', 'gemini', 'responses'])('interrupts %s when its workspace closes', async protocol => {
  const { conn, request, job, session } = await setup(protocol)
  const cancel = vi.fn()
  authorize(request, new Response(new ReadableStream({ cancel }), { headers: { 'Content-Type': 'text/event-stream' } }))
  const rejected = expect(conn.submitAgentText(job)).rejects.toThrow('STALE_PROFILE')
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(3))
  conn.leaveWorkspace(session)
  await rejected
  expect(cancel).toHaveBeenCalledOnce()
})

it.each([['TIMEOUT', '超时'], ['AGENT_SERVICE_UNAVAILABLE', '503'], ['AGENT_GATEWAY_ERROR', '5xx'],
  ['AGENT_INCOMPLETE', '未完整返回'], ['BAD_AGENT_RESPONSE', '协议']])('explains %s without repeating a chargeable request', async (code, hint) => {
  const { sendTextInput } = await import('../../lib/nativeAgent')
  const submitAgentText = vi.fn().mockRejectedValue(Error(`private: ${code}`))
  vi.stubGlobal('window', { workbench: { submitAgentText } })
  try {
    await expect(sendTextInput('a', 'route', input as { role: 'user' | 'assistant'; content: string }[],
      new AbortController().signal, vi.fn())).rejects.toThrow(new RegExp(`^工作台.*${hint}.*未自动重发.*核对本站记录`))
    expect(submitAgentText).toHaveBeenCalledOnce()
  } finally { vi.unstubAllGlobals() }
})

it.each([['AGENT_INCOMPLETE', '未完整返回'], ['AGENT_RESULT_UNKNOWN', '未能确认'], ['NETWORK_ERROR', '未能确认'],
  ['AGENT_SERVICE_UNAVAILABLE', '503'], ['QUOTA_HOLD_FAILED', '预扣额度']])(
  'flushes a short visible response when %s arrives within one render frame', async (code, hint) => {
  const { sendTask } = await import('../../lib/nativeAgent')
  const submitTask = vi.fn(async (_job, publish) => {
    publish('此处已核对')
    throw Error(`IPC: ${code}`)
  })
  const delta = vi.fn()
  vi.stubGlobal('window', { workbench: { submitTask } })
  try {
    await expect(sendTask({ accountId: 'a', model: 'route', mode: 'general', turn: 1, documents: false,
      project: 'p', task: 't', session: 's', resume: null }, new AbortController().signal, delta, vi.fn()))
      .rejects.toThrow(hint)
    expect(delta.mock.calls).toEqual([['此处已核对']])
  } finally { vi.unstubAllGlobals() }
})

it.each([
  ['pre_consume_token_quota_failed', 'QUOTA_HOLD_FAILED'],
  ['other', 'FORBIDDEN'],
])('classifies a 403 by exact quota code without leaking the message or retrying (%s)', async (code, expected) => {
  const { conn, job, request, scope } = await setup('responses', true)
  const options = config(scope)
  authorize(request, Response.json({ error: { code, message: 'private pre_consume_token_quota_failed' } }, { status: 403 }))
  await expect(conn.submitAgentText(job, undefined, options)).rejects.toThrow(new RegExp(`^${expected}$`))
  expect(request.mock.calls.filter(([, init]) => init.method === 'POST')).toHaveLength(1)
  expect(options.execute).not.toHaveBeenCalled()
})
