import { createRequire } from 'node:module'
import { expect, it, vi } from 'vitest'
const load = createRequire(import.meta.url)
const { createConnection } = load('../../../electron/workbench/connection.cjs')
const { fetchModels } = load('../../../electron/workbench/transport.cjs')
const key = 'test-only-not-a-real-key'
const reply = () => Response.json({ data: [{ id: 'a', secret: key }, { id: 'b' }, { id: 'a' }] })
const row = {
  modelId: 'a',
  displayName: 'A',
  protocol: 'messages',
  capabilities: ['text', 'stream'],
  engines: ['general'],
}
function setup(request = vi.fn(async () => reply())) {
  const state = { saved: null as null | Record<string, unknown> }
  const vault = {
    latest: () => state.saved,
    save: vi.fn(
      ({ profileId }) =>
        (state.saved = { profileId, credentialRef: crypto.randomUUID(), mask: '••••', persistent: true }),
    ),
    resolve: () => key,
    forget: vi.fn(() => {
      state.saved = null
    }),
  }
  const revoke = vi.fn()
  const conn = createConnection({ vault, request, verified: [row], revoke })
  return { vault, conn, request, revoke }
}
it('queries fixed billing endpoints with the saved credential and only returns points', async () => {
  const { conn, request } = setup()
  await expect(conn.queryBalance()).rejects.toThrow('NO_CREDENTIAL')
  expect(request).not.toHaveBeenCalled()
  await conn.connect(key)
  request.mockClear().mockResolvedValueOnce(Response.json({ hard_limit_usd: '100', private: key }))
    .mockResolvedValueOnce(Response.json({ total_usage: 4321 }))
  expect(await conn.queryBalance()).toEqual({ total: 1250, used: 540, remaining: 710 })
  expect(request).toHaveBeenCalledTimes(2)
  const options = expect.objectContaining({ method: 'GET', redirect: 'error', credentials: 'omit',
    cache: 'no-store', headers: { Authorization: `Bearer ${key}` } })
  expect(request).toHaveBeenNthCalledWith(1, 'https://vip.aittco.com/v1/dashboard/billing/subscription', options)
  expect(request).toHaveBeenNthCalledWith(2, expect.stringMatching(
    /^https:\/\/vip\.aittco\.com\/v1\/dashboard\/billing\/usage\?start_date=2023-01-01&end_date=\d{4}-\d\d-\d\d$/,
  ), options)
  request.mockResolvedValueOnce(Response.json({ system_hard_limit_usd: 1 }))
    .mockResolvedValueOnce(Response.json({ used_amount_usd: '2', total_usage: 0 }))
  expect(await conn.queryBalance()).toEqual({ total: 12, used: 25, remaining: 0 })
})

it.each([{}, { total_usage: -1 }, { total_usage: ' ' }, { total_usage: true },
  { total_usage: '1e50' }, { error: 'private', total_usage: 0 }])('rejects invalid billing data %j', async usage => {
  const { conn, request } = setup()
  await conn.connect(key)
  request.mockResolvedValueOnce(Response.json({ hard_limit_usd: 10 })).mockResolvedValueOnce(Response.json(usage))
  await expect(conn.queryBalance()).rejects.toThrow(/^BAD_BALANCE$/)
})

it.each(['replace', 'disconnect', 'invalidate'])('discards late billing replies on %s', async action => {
  const { conn, request } = setup()
  await conn.connect(key)
  let finish!: (response: Response) => void
  const pending = new Promise<Response>(resolve => { finish = resolve })
  request.mockReturnValueOnce(pending).mockResolvedValueOnce(Response.json({ total_usage: 0 }))
  const result = conn.queryBalance()
  if (action === 'replace') await conn.connect('replacement-key')
  else conn[action]()
  finish(Response.json({ hard_limit_usd: 10 }))
  await expect(result).rejects.toThrow('STALE_PROFILE')
})

it('retains the authorization lifetime for the same account and ends it on replacement or logout', async () => {
  const { conn } = setup()
  expect(conn.accountSignal()).toBeNull()
  await conn.connect(key)
  const first = conn.accountSignal()
  await conn.connect(key)
  expect(conn.accountSignal()).toBe(first)
  expect(first.aborted).toBe(false)
  await conn.connect('test-replacement')
  expect(first.aborted).toBe(true)
  const second = conn.accountSignal()
  conn.invalidate()
  expect(second.aborted).toBe(true)
  const third = conn.accountSignal()
  conn.disconnect()
  expect(third.aborted).toBe(true)
  expect(conn.accountSignal()).toBeNull()
})
it('revalidates a repeated import without rotating the principal or stopping a running task', async () => {
  const { conn, request, vault, revoke } = setup()
  await conn.connect(key)
  const first = conn.principal()
  expect(await conn.connect(key)).toMatchObject({ unchanged: true, authorized: 2 })
  expect(conn.principal()).toBe(first)
  expect(request).toHaveBeenCalledTimes(2)
  expect(vault.save).toHaveBeenCalledOnce()
  expect(revoke).toHaveBeenCalledOnce()
})
it('allows verified replacement when an old record cannot be decrypted', async () => {
  const {conn,vault}=setup()
  const latest=vault.latest
  vault.latest=vi.fn(latest).mockImplementationOnce(()=>{throw Error('CREDENTIAL_UNAVAILABLE')})
  expect(await conn.connect(key)).toMatchObject({authorized:2})
  expect(vault.save).toHaveBeenCalledOnce()
})
it('keeps a temporary principal when the same key is submitted again',async()=>{
  const {conn,vault,revoke}=setup()
  vault.latest=()=>({persistent:false,credentialRef:'temporary',mask:'••••'})
  expect(await conn.connect(key)).toMatchObject({unchanged:true,persistent:false})
  expect(vault.save).not.toHaveBeenCalled()
  expect(revoke).not.toHaveBeenCalled()
})
it('loads only the fixed site, persists on success and exposes no secrets or unverified capabilities', async () => {
  const { conn, vault, request, revoke } = setup()
  const info = await conn.connect(key)
  expect(request).toHaveBeenCalledWith(
    'https://vip.aittco.com/v1/models',
    expect.objectContaining({
      redirect: 'error',
      method: 'GET',
      headers: { Authorization: 'Bearer ' + key },
    }),
  )
  expect(info).toEqual({ mask: '••••', persistent: true, authorized: 2, models: [row] })
  expect(vault.save).toHaveBeenCalledOnce()
  expect(revoke).toHaveBeenCalledOnce()
  expect(conn.status()).toEqual({ mask: '••••', persistent: true })
  expect(await conn.listModels({ profileId: 'workbench' })).toEqual([row])
  expect(request).toHaveBeenCalledOnce()
  await conn.disconnect()
  expect(vault.forget).toHaveBeenCalledOnce()
  expect(conn.status()).toBeNull()
  await expect(conn.listModels({ profileId: 'workbench' })).rejects.toThrow('NO_CREDENTIAL')
})
it.each([
  [401, 'UNAUTHORIZED'],
  [403, 'FORBIDDEN'],
  [429, 'RATE_LIMITED'],
  [402, 'INSUFFICIENT_BALANCE'],
  [500, 'NETWORK_ERROR'],
] as const)('never returns gateway text or saves a rejected key (%i)', async (status, code) => {
  const { conn, vault } = setup(vi.fn(async () => new Response(key, { status })))
  await expect(conn.connect(key)).rejects.toThrow(code)
  expect(vault.save).not.toHaveBeenCalled()
})
it('rejects malformed or oversized lists, invalid key format and unsafe URL overrides', async () => {
  for (const response of [
    new Response(key),
    Response.json({ data: [{ message: key }] }),
    new Response('x'.repeat(1048577)),
  ]) {
    await expect(fetchModels(key, async () => response)).rejects.toThrow('BAD_CATALOG')
  }
  const { conn, request } = setup()
  await expect(conn.connect('one\ntwo')).rejects.toThrow('BAD_REQUEST')
  await expect(conn.listModels({ profileId: 'elsewhere' })).rejects.toThrow()
  expect(request).not.toHaveBeenCalled()
})
it('a late connection cannot restore a disconnected credential', async () => {
  let release!: (result: Response) => void
  const { conn, vault } = setup(
    vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          release = resolve
        }),
    ),
  )
  const pending = conn.connect(key)
  conn.disconnect()
  release(reply())
  await expect(pending).rejects.toThrow('STALE_PROFILE')
  expect(vault.save).not.toHaveBeenCalled()
})
it('a revoked credential cannot reuse a cached menu', async () => {
  const { conn, request } = setup()
  await conn.connect(key)
  request.mockImplementation(async () => new Response(key, { status: 401 }))
  await expect(conn.refresh()).rejects.toThrow('UNAUTHORIZED')
  await expect(conn.listModels({ profileId: 'workbench' })).rejects.toThrow('UNAUTHORIZED')
})

it('lists only authorized preview names separately from verified routes and removes them on refresh', async () => {
  const { vault, revoke } = setup()
  const request = vi.fn().mockResolvedValueOnce(Response.json({ data: [
    { id: 'claude-sonnet-5-6', displayName: key }, { id: 'gpt-6.3-astra' }, { id: 'other' },
  ] })).mockResolvedValueOnce(Response.json({ data: [{ id: 'other' }] }))
  const conn = createConnection({ vault, revoke, request, preview: true })
  const result = await conn.connect(key)
  expect(result).toMatchObject({ authorized: 3, models: [], previewNames: ['Claude Sonnet 5.6', 'GPT-6.3 Astra'] })
  expect(JSON.stringify(result)).not.toContain(key)
  expect(request).toHaveBeenCalledOnce()
  expect(await conn.refresh()).toMatchObject({ models: [], previewNames: [] })
  expect(await setup().conn.connect(key)).not.toHaveProperty('previewNames')
})
