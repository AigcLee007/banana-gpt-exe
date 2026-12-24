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
