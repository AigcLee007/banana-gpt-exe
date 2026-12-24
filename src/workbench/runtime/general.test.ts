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
