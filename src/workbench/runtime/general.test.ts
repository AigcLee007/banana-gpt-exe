import { createRequire } from 'node:module'
import { expect, it, vi } from 'vitest'
const { createConnection } = createRequire(import.meta.url)('../../../electron/workbench/connection.cjs')
const row = (modelId: string, protocol = 'responses') => ({ modelId, protocol, displayName: modelId,
  capabilities: ['text', 'stream'], engines: ['general'] })
const key = 'offline-test-login'
const input = [{ role: 'user', content: '甲' }, { role: 'assistant', content: '乙' }, { role: 'user', content: '丙' }]
async function setup(protocol = 'responses') {
  const verified = [row('route', protocol), row('dup'), row('dup'), row('bad/path'), row('denied'),
    { ...row('tools'), engines: ['codex'], capabilities: ['text', 'stream', 'tools'] }]
  const request = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ data:
    ['route', 'unknown', 'dup', 'bad/path', 'tools'].map(id => ({ id, protocol: 'gemini' })) }))
  const vault = { latest: () => ({ credentialRef: 'ref', persistent: true, mask: '****' }), resolve: () => key,
    workspace: () => ({ read: () => null }) }
  const conn = createConnection({ vault, request, verified })
  const { session } = conn.openWorkspace()
  const { options, accountId } = await conn.textOptions(session)
  expect(options).toEqual([{ modelId: 'route', displayName: 'route', protocol }])
  const job = { accountId, localId: 'turn', model: 'route', input }
  return { conn, job, request, session }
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
