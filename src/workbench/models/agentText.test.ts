import { createRequire } from 'node:module'
import { expect, it, vi } from 'vitest'
import { AGENT_TEXT_MODELS } from '../../lib/bananaModels'
import { nativeTextSettings } from '../../lib/nativeAgent'
import { getActiveApiProfile, normalizeSettings } from '../../lib/apiProfiles'

it('keeps only a keyless workbench profile when preparing classic native text', () => {
  const settings = normalizeSettings(nativeTextSettings('gpt-6.1-sol'))
  expect(settings.profiles).toHaveLength(1)
  expect(settings).toMatchObject({ apiKey: '', agentTextModel: 'gpt-6.1-sol', agentWebSearch: false, customProviders: [] })
  expect(getActiveApiProfile(settings)).toMatchObject({ id: 'workbench', apiKey: '', apiProxy: false, apiMode: 'responses' })
})

const { createConnection } = createRequire(import.meta.url)('../../../electron/workbench/connection.cjs')
const key = 'offline-agent-fixture'
const message = { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '回复' }] }
const reply = () => Response.json({ status: 'completed', output: [message], private: key })
async function fixture(models = AGENT_TEXT_MODELS.map(item => item.model)) {
  const request = vi.fn(async (url: string, _options: RequestInit) => url.endsWith('/models')
    ? Response.json({ data: models.map(id => ({ id })) }) : reply())
  const vault = { latest: () => ({ credentialRef: 'ref', persistent: true, mask: '****' }), resolve: () => key,
    workspace: () => ({ read: () => null }) }
  const conn = createConnection({ vault, request, revoke: vi.fn() })
  const { accountId } = await conn.agentAccount()
  const job = { accountId, localId: 'turn', model: AGENT_TEXT_MODELS[0].model, input: [{ role: 'user', content: '你好' }] }
  return { conn, request, job }
}

it('binds classic tool and title requests to both selections and rejects unsafe continuations', async () => {
  const { conn, request, job } = await fixture()
  const imageId = (await conn.imageAccount()).accountId
  const tools = ['generate_image', 'generate_image_batch', 'continue_generation']
    .map(name => ({ name, type: 'function', strict: true }))
  const turn = { ...job, imageId, instructions: 'draw', tools }
  await expect(conn.submitAgentText({ ...turn, imageId: 'stale' })).rejects.toThrow('STALE_PROFILE')
  await expect(conn.submitAgentText({ ...turn, tools: [{ type: 'web_search' }] })).rejects.toThrow('BAD_REQUEST')
  await expect(conn.submitAgentText({ ...turn, url: 'other' })).rejects.toThrow('BAD_REQUEST')
  expect(request).not.toHaveBeenCalled()
  expect(await conn.submitAgentText({ ...turn, tools: [] })).toEqual({ output: [message] })
  expect(JSON.parse(String(request.mock.calls[1][1].body))).toMatchObject({ max_output_tokens: 32 })
  const call = { type: 'function_call', name: 'generate_image', arguments: '{}', call_id: 'c' }
  for (const output of [[call, call], [{ ...call, name: 'other' }], [{ ...call, arguments: JSON.stringify({ key }) }]]) {
    request.mockResolvedValueOnce(Response.json({ data: [{ id: job.model }] }))
      .mockResolvedValueOnce(Response.json({ status: 'completed', output }))
    await expect(conn.submitAgentText(turn)).rejects.toThrow('BAD_AGENT_RESPONSE')
  }
})

it('limits workspace text choices to supported, currently authorized IDs and checks again on send', async () => {
  const { conn, request, job } = await fixture(['gpt-6-astra'])
  request.mockResolvedValueOnce(Response.json({ data: [{ id: 'gpt-6-astra' }, { id: 'unknown', private: key }] }))
  const { session } = conn.openWorkspace()
  await expect(conn.textOptions('stale')).rejects.toThrow('STALE_PROFILE')
  const selection = await conn.textOptions(session)
  expect(selection.accountId).not.toBe(job.accountId)
  expect(selection.models).toEqual(['gpt-6-astra'])
  request.mockResolvedValueOnce(Response.json({ data: [] }))
  await expect(conn.submitAgentText({ ...job, accountId: selection.accountId })).rejects.toThrow('MODEL_UNAVAILABLE')
  expect(request.mock.calls.every(([url]) => url.endsWith('/models'))).toBe(true)
})

it('discards a late workspace model list after navigation', async () => {
  const { conn, request } = await fixture()
  let finish!: (response: Response) => void
  request.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  const result = conn.textOptions(conn.openWorkspace().session)
  await vi.waitFor(() => expect(request).toHaveBeenCalled())
  conn.invalidate()
  finish(Response.json({ data: [{ id: 'gpt-6-astra' }] }))
  await expect(result).rejects.toThrow()
})

it.each(AGENT_TEXT_MODELS)('uses the selected login and text-only Responses request for $model', async ({ model }) => {
  const { conn, request, job } = await fixture()
  expect(await conn.submitAgentText({ ...job, model })).toEqual({ text: '回复' })
  expect(request).toHaveBeenCalledTimes(2)
  const [url, options] = request.mock.calls[1]
  expect(url).toBe('https://vip.aittco.com/v1/responses')
  expect(options).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'error',
    headers: { Authorization: 'Bearer ' + key } })
  expect(JSON.parse(String(options.body))).toEqual({ model, input: job.input, store: false, stream: true })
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

const frame = (type: string, fields: object) => `data: ${JSON.stringify({ type, ...fields })}\r\n\r\n`
const delta = (text: string) => frame('response.output_text.delta', { delta: text })
const completed = frame('response.completed', { response: { status: 'completed', output: [message] } })
async function streaming() {
  const { conn, request, job } = await fixture()
  let stream!: ReadableStreamDefaultController<Uint8Array>
  const cancelled = vi.fn()
  const body = new ReadableStream<Uint8Array>({ start(controller) { stream = controller }, cancel: cancelled })
  request.mockResolvedValueOnce(Response.json({ data: [{ id: job.model }] }))
    .mockResolvedValueOnce(new Response(body, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } }))
  const chunks: string[] = []
  const result = conn.submitAgentText(job, (text: string) => chunks.push(text))
  const write = (value: string) => stream.enqueue(new TextEncoder().encode(value))
  return { conn, request, job, stream, cancelled, chunks, result, write }
}

it('streams split UTF-8 before completion and returns only the final text', async () => {
  const { stream, chunks, result, write, cancelled } = await streaming()
  for (const byte of new TextEncoder().encode(': heartbeat\r\n\r\n' + delta('回'))) stream.enqueue(Uint8Array.of(byte))
  await vi.waitFor(() => expect(chunks).toEqual(['回']))
  write(frame('response.reasoning_text.delta', { delta: 'private' }) + delta('复') + completed)
  expect(await result).toEqual({ text: '回复' })
  expect(chunks.join('')).toBe('回复')
  expect(cancelled).toHaveBeenCalledOnce()
})

it.each(['cancel', 'replace', 'navigation'])('closes the live stream on %s and drops queued updates', async action => {
  const { conn, job, chunks, result, write, cancelled } = await streaming()
  const rejected = expect(result).rejects.toThrow(action === 'cancel' ? 'AGENT_CANCELLED'
    : action === 'navigation' ? 'AGENT_INTERRUPTED' : 'STALE_PROFILE')
  write(delta('回'))
  await vi.waitFor(() => expect(chunks).toEqual(['回']))
  write(delta('迟到'))
  if (action === 'cancel') conn.cancelAgentText(job.localId)
  else if (action === 'navigation') conn.invalidate('navigation')
  else conn.invalidate()
  await rejected
  expect(chunks).toEqual(['回'])
  expect(cancelled).toHaveBeenCalledOnce()
})

it.each(['truncated', 'failed', 'mismatch', 'secret', 'tool', 'malformed', 'oversize'])(
  'fails closed on %s without retrying or disclosing raw data', async reason => {
    const { chunks, result, write, stream, request } = await streaming()
    if (reason === 'truncated') write(delta('回'))
    if (reason === 'failed') write(frame('response.failed', { error: key }))
    if (reason === 'mismatch') write(delta('不同') + completed)
    if (reason === 'secret') write(delta(key.slice(0, 5)) + delta(key.slice(5)))
    if (reason === 'tool') write(frame('response.output_item.added', { item: { type: 'function_call' } }) + completed)
    if (reason === 'malformed') write('data: {bad}\n\n')
    if (reason === 'oversize') write(delta('a'.repeat(1024 * 1024 + 1)))
    stream.close()
    await expect(result).rejects.toThrow(/^BAD_AGENT_RESPONSE$/)
    if (reason === 'secret' || reason === 'oversize') expect(chunks).toEqual([])
    expect(request).toHaveBeenCalledTimes(2)
  },
)
