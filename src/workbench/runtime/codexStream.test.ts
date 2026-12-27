import { createRequire } from 'node:module'
import { expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const model = 'gpt-6.3-astra'
const tools = [{ name: 'lookup', description: '按序号查找', parameters: {
  type: 'object', properties: { i: { type: 'integer' } }, required: ['i'], additionalProperties: false,
} }]
const call = { type: 'function_call', name: 'lookup', call_id: 'call_123', arguments: '{"i":2}' }
const message = { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '回复' }] }
const usage = { input_tokens: 15, output_tokens: 5 }
function end(output: object[], extra = {}) {
  return { type: 'response.completed', response: { status: 'completed', id: 'resp_123', model, usage, output, ...extra } }
}
function stream(...frames: object[]) {
  const bytes = new TextEncoder().encode(frames.map(frame => `data: ${JSON.stringify(frame)}\r\n\r\n`).join(''))
  return new Response(new ReadableStream({ start(controller) {
    for (const value of bytes) controller.enqueue(Uint8Array.of(value))
    controller.close()
  } }), { headers: { 'Content-Type': 'text/event-stream' } })
}
function session(extra = {}) {
  const { createSession } = require('../../../electron/workbench/codexStream.cjs')
  return createSession({ model, tools, input: [{ role: 'user', content: '查' }], instructions: '测试',
    ...extra })
}
function relay(state: ReturnType<typeof session>, frames: object[], output: object[] = []) {
  return state.relay(stream(...frames), new AbortController().signal, (frame: object) => output.push(frame))
}

it('checks the whole response and usage before forwarding any dynamic function to Codex', async () => {
  for (const [output, error] of [
    [[call, { ...call, call_id: 'next', arguments: '{"i":"2"}' }], 'BAD_TOOL_ARGUMENTS'],
    [[call, { ...call, call_id: 'next', name: 'read_file' }], 'BAD_TOOL_ARGUMENTS'],
    [[call, call], 'BAD_AGENT_RESPONSE'],
    [[{ type: 'local_shell_call' }], 'BAD_AGENT_RESPONSE'],
  ] as const) {
    const emitted: object[] = []
    await expect(relay(session(), [{ type: 'response.output_item.done', item: call }, end([...output])], emitted))
      .rejects.toThrow(error)
    expect(JSON.stringify(emitted)).not.toContain('call_123')
  }
})

it('checks usage before dispatching tools even with no cumulative limit', async () => {
  await expect(relay(session(), [end([call], { usage: { input_tokens: 100000, output_tokens: 100 } })])).resolves.toBeUndefined()
  await expect(relay(session(), [end([call], { usage: null })])).rejects.toThrow('TOOL_USAGE_UNKNOWN')
  await expect(relay(session(), [end([call], { usage: { ...usage, output_tokens: -1 } })]))
    .rejects.toThrow('TOOL_USAGE_UNKNOWN')
})

it('preserves split UTF-8, emits only visible assistant text and requires a matching completed response', async () => {
  const state = session(), emitted: { type: string, delta?: string }[] = []
  const delta = { type: 'response.output_text.delta', delta: '回复' }
  await relay(state, [{ type: 'response.reasoning_summary_text.delta', delta: '私有' }, delta, end([message])], emitted)
  expect(emitted.filter(x => x.delta).map(x => x.delta)).toEqual(['回复'])
  expect(state.result()).toEqual({ text: '回复', inputTokens: 15, outputTokens: 5, toolCalls: 0 })
  for (const frames of [
    [delta, end([call])], [delta, end([message], { model: 'other' })], [{ type: 'response.failed' }],
  ]) await expect(relay(session(), frames)).rejects.toThrow('BAD_AGENT_RESPONSE')
  for (const frames of [
    [delta], [end([message], { status: 'incomplete' })], [{ type: 'response.incomplete' }],
    [{ type: 'response.cancelled' }], [end([{ ...call, status: 'incomplete' }])],
  ]) await expect(relay(session(), frames)).rejects.toThrow('AGENT_INCOMPLETE')
})

it('requires an exact dynamic call, consumes its id once and refuses a second delivery', async () => {
  const state = session()
  await relay(state, [end([call])])
  const args = { callId: 'call_123', tool: 'lookup', arguments: { i: 2 } }
  expect(() => state.take({ ...args, arguments: { i: 4 } })).toThrow('BAD_TOOL_ARGUMENTS')
  expect(() => state.take({ ...args, namespace: 'system' })).toThrow('BAD_TOOL_ARGUMENTS')
  expect(state.take(args)).toEqual({ id: 'call_123', name: 'lookup', args: { i: 2 } })
  expect(() => state.take(args)).toThrow('BAD_TOOL_ARGUMENTS')
  expect(() => state.result()).toThrow('BAD_AGENT_RESPONSE')
})

const local = { model, stream: true, store: false, input: [{ role: 'developer', content: 'private-cli-config' }] }
it('has no implicit retry or model fallback and strips local instructions, metadata and tool definitions', async () => {
  const state = session()
  for (const changes of [{ model: 'other' }, { stream: false }, { store: true }, { input: null }]) {
    expect(() => state.request({ ...local, ...changes })).toThrow('BAD_AGENT_RESPONSE')
  }
  const body = state.request({ ...local, tools: [{ name: 'read_file' }], client_metadata: { id: 'private' } })
  expect(body).toEqual({ model, input: [{ role: 'user', content: '查' }], instructions: '测试',
    stream: true, store: false, tools: [{ ...tools[0], type: 'function' }] })
  expect(() => state.request(local)).toThrow('BAD_AGENT_RESPONSE')
  await relay(state, [end([call])])
  expect(() => state.request(local)).toThrow('BAD_AGENT_RESPONSE')
  state.take({ callId: call.call_id, tool: call.name, arguments: { i: 2 } })
  expect(() => state.request(local)).toThrow('BAD_AGENT_RESPONSE')
  state.reply(call.call_id, { result: '好' })
  const native = { type: 'function_call_output', call_id: call.call_id, output: '{"result":"好"}' }
  for (const input of [[], [{ ...native, output: 'wrong' }], [native, native]]) {
    expect(() => state.request({ ...local, input })).toThrow('BAD_AGENT_RESPONSE')
  }
  const next = state.request({ ...local, input: [native] })
  expect(next.input.slice(-2)).toEqual([call, native])
  expect(() => state.request({ ...local, input: [native] })).toThrow('BAD_AGENT_RESPONSE')
  await relay(state, [end([message])])
  expect(() => state.request({ ...local, input: [native] })).toThrow('BAD_AGENT_RESPONSE')
})

it('bounds dynamic results and requires a matching dispatch before replying', async () => {
  const state = session()
  expect(() => state.reply(call.call_id, { value: '提前' })).toThrow('BAD_TOOL_RESULT')
  await relay(state, [end([call])])
  expect(() => state.reply(call.call_id, {})).toThrow('BAD_TOOL_RESULT')
  state.take({ callId: call.call_id, tool: call.name, arguments: { i: 2 } })
  for (const data of [undefined, null, [], 'text', { data: '字'.repeat(24000) }]) {
    expect(() => state.reply(call.call_id, data)).toThrow('BAD_TOOL_RESULT')
  }
  expect(state.reply(call.call_id, { ok: true })).toEqual({
    success: true, contentItems: [{ type: 'inputText', text: '{"ok":true}' }],
  })
  expect(() => state.reply(call.call_id, { ok: true })).toThrow('BAD_TOOL_RESULT')
})

it('keeps a complete final GPT answer, withholds tools and blocks calls on the reserved request', async () => {
  for (const valid of [true, false]) {
    const state = session({ answerOnly: () => true })
    const body = state.request(local)
    expect(body).not.toHaveProperty('tools')
    if (valid) {
      await relay(state, [end([message], { usage: { input_tokens: 120, output_tokens: 20 } })])
      expect(state.result()).toMatchObject({ text: '回复', inputTokens: 120, outputTokens: 20 })
    } else {
      await expect(relay(state, [end([call])])).rejects.toThrow('TOOL_BUDGET')
      expect(() => state.take({ callId: call.call_id, tool: call.name, arguments: { i: 2 } })).toThrow()
    }
  }
})

it('verifies the native receipt without forwarding the digest in place of a large tool result', async () => {
  const state = session()
  state.request(local)
  await relay(state, [end([call])])
  state.take({ callId: call.call_id, tool: call.name, arguments: { i: 2 } })
  const value = { text: '订单'.repeat(4000) }
  const echo = state.reply(call.call_id, value).contentItems[0].text
  expect(echo).toMatch(/^workbench:[a-f0-9]{64}$/)
  const item = { type: 'function_call_output', call_id: call.call_id, output: echo }
  expect(() => state.request({ ...local, input: [{ ...item, output: echo + '0' }] })).toThrow('BAD_AGENT_RESPONSE')
  const next = state.request({ ...local, input: [item] })
  expect(next.input.at(-1).output).toEqual(JSON.stringify(value))
})

it('keeps one exact read per page on the native edit wire without altering local calls or changed versions', async () => {
  const state = session({ tools: [{ ...tools[0], name: 'read_file' }], flow: { nativeEdit: true, prepare: (x: unknown) => x } })
  state.request(local)
  const calls = ['a', 'b', 'c', 'd'].map((call_id, i) => ({ ...call, name: 'read_file', call_id, arguments: JSON.stringify({ i: i === 3 ? 1 : 0 }) }))
  await relay(state, [end(calls)])
  const text = 'unchanged'.repeat(150)
  const input = calls.map(({ call_id, arguments: args }) => {
    state.take({ callId: call_id, tool: 'read_file', arguments: JSON.parse(args) })
    const echo = state.reply(call_id, { path: 'test.js', text, version: call_id === 'c' ? 'new' : 'old' })
    return { type: 'function_call_output', call_id, output: echo.contentItems[0].text }
  })
  const next = state.request({ ...local, input })
  expect(next.input.slice(1, 5)).toEqual(calls)
  expect(next.input.slice(5).map((m: { output: string }) => JSON.parse(m.output))).toEqual([
    { identicalRead: 'b' }, { path: 'test.js', text, version: 'old' },
    { path: 'test.js', text, version: 'new' }, { path: 'test.js', text, version: 'old' },
  ])
})

it('references search context only inside a retained page with the same path and version', async () => {
  const names = ['read_file', 'search_project']
  const state = session({ tools: names.map(name => ({ ...tools[0], name })),
    flow: { nativeEdit: true, prepare: (input: unknown) => input } })
  state.request(local)
  await relay(state, [end(names.map(name => ({ ...call, name, call_id: name })))])
  const context = 'target'.repeat(140)
  const hit = { path: 'a.js', line: 1, version: 'v', offset: 0, context, excerpt: 'target' }
  const matches = [hit, { ...hit, version: 'old' }, { ...hit, path: 'b.js' }, { ...hit, context: context + 'other' }]
  const input = names.map(name => {
    state.take({ callId: name, tool: name, arguments: { i: 2 } })
    const echo = state.reply(name, name === 'read_file' ? { path: hit.path, version: hit.version, text: context } : { matches, truncated: true })
    return { type: 'function_call_output', call_id: name, output: echo.contentItems[0].text }
  })
  const next = state.request({ ...local, input })
  expect(JSON.parse(next.input.at(-1).output)).toEqual({ truncated: true, matches: [
    { path: hit.path, line: 1, offset: 0, version: 'v', excerpt: 'target', contextInRead: 'read_file' }, ...matches.slice(1),
  ] })
  expect(JSON.parse(next.input.at(-2).output).text).toBe(context)
})

it('requires an explicit review at document handoff without changing the normal registry', async () => {
  const { createTaskTools } = require('../../../electron/workbench/taskTools.cjs')
  const { tools: registry } = createTaskTools({ turns: [], reviewPlan: () => undefined })
  const plan = registry.find((t: { name: string }) => t.name === 'update_plan')
  const before = structuredClone(plan)
  for (const review of [undefined, 'normal', 'docs_only', 'reopen']) {
    const state = session({ tools: [plan, { ...tools[0], name: 'edit_file' }], flow: {
      prepare: (x: unknown) => x, deliveryFocus: () => true, documentDecision: () => true,
    } })
    expect(state.request(local).tools).toHaveLength(1)
    const args = { steps: [{ step: 'report', status: 'pending' }], review }
    const result = relay(state, [end([{ ...call, name: 'update_plan', arguments: JSON.stringify(args) }])])
    if (!review || review === 'normal') await expect(result).rejects.toThrow('BAD_TOOL_ARGUMENTS')
    else await expect(result).resolves.toBeUndefined()
    expect(plan).toEqual(before)
  }
})
