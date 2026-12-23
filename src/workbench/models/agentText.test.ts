import { createRequire } from 'node:module'
import { expect, it, vi } from 'vitest'
import { AGENT_TEXT_MODELS } from '../../lib/bananaModels'

const { createConnection } = createRequire(import.meta.url)('../../../electron/workbench/connection.cjs')
const key = 'offline-agent-fixture'
const message = { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '回复' }] }
const reply = () => Response.json({ status: 'completed', output: [message], private: key })
async function fixture(models = AGENT_TEXT_MODELS.map(item => item.model)) {
  const request = vi.fn(async (url: string, _options: RequestInit) => url.endsWith('/models')
    ? Response.json({ data: models.map(id => ({ id })) }) : reply())
  const vault = { latest: () => ({ credentialRef: 'ref', persistent: true, mask: '****' }), resolve: () => key }
  const conn = createConnection({ vault, request, revoke: vi.fn() })
  const { accountId } = await conn.agentAccount()
  const job = { accountId, localId: 'turn', model: AGENT_TEXT_MODELS[0].model, input: [{ role: 'user', content: '你好' }] }
  return { conn, request, job }
}

it.each(AGENT_TEXT_MODELS)('uses the selected login and text-only Responses request for $model', async ({ model }) => {
  const { conn, request, job } = await fixture()
  expect(await conn.submitAgentText({ ...job, model })).toEqual({ text: '回复' })
  expect(request).toHaveBeenCalledTimes(2)
  const [url, options] = request.mock.calls[1]
  expect(url).toBe('https://vip.aittco.com/v1/responses')
  expect(options).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'error',
    headers: { Authorization: 'Bearer ' + key } })
  expect(JSON.parse(String(options.body))).toEqual({ model, input: job.input, store: false, stream: false })
})

it('rejects invalid fields, tools, non-text data and stale selections before network I/O', async () => {
  const { conn, request, job } = await fixture()
  for (const extra of [{ url: 'other' }, { tools: [] }, { model: 'unknown' }, { input: [] },
    { input: [{ role: 'system', content: 'x' }] }, { input: [{ role: 'user', content: [{}] }] }]) {
    await expect(conn.submitAgentText({ ...job, ...extra })).rejects.toThrow('BAD_REQUEST')
  }
  conn.invalidate()
  await expect(conn.submitAgentText(job)).rejects.toThrow('STALE_PROFILE')
  expect(request).not.toHaveBeenCalled()
})

it('does not post if the active account lacks the selected model', async () => {
  const { conn, request, job } = await fixture([])
  await expect(conn.submitAgentText(job)).rejects.toThrow('MODEL_UNAVAILABLE')
  expect(request).toHaveBeenCalledOnce()
})

it.each(['cancel', 'invalidate'])('aborts pending text, rejects duplicates and ignores late results on %s', async action => {
  const { conn, request, job } = await fixture()
  let finish!: (response: Response) => void
  request.mockImplementationOnce(async () => Response.json({ data: [{ id: job.model }] }))
    .mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve }))
  const result = conn.submitAgentText(job)
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2))
  await expect(conn.submitAgentText(job)).rejects.toThrow('BAD_REQUEST')
  if (action === 'cancel') conn.cancelAgentText(job.localId)
  else conn.invalidate()
  expect(request.mock.calls[1][1].signal?.aborted).toBe(true)
  finish(reply())
  await expect(result).rejects.toThrow(action === 'cancel' ? 'AGENT_CANCELLED' : 'STALE_PROFILE')
})

it('rejects tool output and private error bodies without retrying', async () => {
  const { conn, request, job } = await fixture()
  request.mockImplementation(async url => url.endsWith('/models') ? Response.json({ data: [{ id: job.model }] })
    : Response.json({ output: [message, { type: 'function_call', arguments: key }] }))
  await expect(conn.submitAgentText(job)).rejects.toThrow(/^BAD_AGENT_RESPONSE$/)
  expect(request).toHaveBeenCalledTimes(2)
})
