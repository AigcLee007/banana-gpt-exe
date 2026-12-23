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
