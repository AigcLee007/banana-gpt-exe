import { EventEmitter } from 'node:events'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it, onTestFinished, vi } from 'vitest'

const { snapshot, openVault } = createRequire(import.meta.url)('../../../electron/workbench/credentials.cjs')

it('只导出凭据版本引用', () => {
  const result = snapshot({ profileId: 'p', apiKey: 'test-only', headers: { key: 'test-only' } }, 'version1')
  expect(result).toEqual({ profileId: 'p', credentialRef: 'version1' })
})

const scope = { profileId: 'p', origin: 'https://example.test' }
const key = 'fake-for-tests-1234'
const other = { ...scope, origin: 'https://example.test:8443' }

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'vault-test-'))
  const filename = join(dir, 'vault.sqlite')
  const values = new Map<string, string>()
  const safeStorage = {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString(value: string) {
      const id = String(values.size)
      values.set(id, value)
      return Buffer.from(id)
    },
    decryptString: (data: Buffer) => values.get(data.toString())!,
  }
  const open = (platform = 'linux') => {
    const vault = openVault({ filename, safeStorage, platform })
    onTestFinished(() => vault.close())
    return vault
  }
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  return { open, filename, safeStorage }
}

it('keeps historical versions across restarts without returning or storing cleartext', () => {
  const { open, filename } = fixture()
  const vault = open()
  expect(vault.latest(scope)).toBeNull()
  const first = vault.save({ ...scope, apiKey: key })
  expect(first).toEqual({ profileId: 'p', credentialRef: expect.any(String), mask: '••••1234', persistent: true })
  const second = vault.save({ ...scope, apiKey: 'short' })
  expect(second.mask).toBe('••••')
  vault.close()
  expect(readFileSync(filename).includes(key)).toBe(false)
  const reopened = open()
  expect(reopened.latest(scope)).toEqual(second)
  expect(reopened.resolve({ ...scope, ...first })).toBe(key)
  expect(reopened.resolve({ ...scope, ...second })).toBe('short')
  expect(() => reopened.resolve({ ...first, ...other })).toThrow('CREDENTIAL_UNAVAILABLE')
  expect(() => reopened.resolve({ ...scope, ...first, profileId: 'q' })).toThrow('CREDENTIAL_UNAVAILABLE')
})

const historical = { ...scope, apiKey: key, sourceId: 'videoTasks/task-1' }

it('reuses a frozen version across retries without ever making it active', () => {
  const { open, filename } = fixture()
  const vault = open()
  const first = vault.freeze(historical)
  expect(first).toEqual({ profileId: 'p', credentialRef: expect.any(String), mask: '••••1234', persistent: true })
  expect(vault.latest(scope)).toBeNull()
  vault.close()
  expect(readFileSync(filename).includes(key)).toBe(false)
  expect(readFileSync(filename).includes(historical.sourceId)).toBe(false)
  const reopened = open()
  expect(reopened.latest(scope)).toBeNull()
  const active = reopened.save({ ...scope, apiKey: 'current' })
  expect(reopened.freeze(historical)).toEqual(first)
  const second = reopened.freeze({ ...historical, sourceId: active.credentialRef })
  expect(second.credentialRef).not.toBe(first.credentialRef)
  expect(reopened.latest(scope)).toEqual(active)
  expect(reopened.resolve({ ...scope, ...first })).toBe(key)
  expect(() => reopened.resolve({ ...other, ...first })).toThrow('CREDENTIAL_UNAVAILABLE')
})

it('keeps frozen references out of account selection even if supersession markers are lost', () => {
  const { open, filename } = fixture()
  const vault = open()
  const active = vault.save({ ...scope, apiKey: 'current' })
  const frozen = vault.freeze(historical)
  vault.close()
  const db = new DatabaseSync(filename)
  try {
    db.exec('DELETE FROM superseded')
    db.prepare('UPDATE frozen_sources SET ref=?').run(active.credentialRef)
  } finally {
    db.close()
  }
  const reopened = open()
  expect(reopened.latest(scope)).toEqual(active)
  expect(() => reopened.freeze({ ...historical, apiKey: 'current' })).toThrow('CREDENTIAL_UNAVAILABLE')
  expect(reopened.resolve({ ...scope, ...frozen })).toBe(key)
})

it('rejects changes to a frozen task until its scope is forgotten', () => {
  const { open, safeStorage } = fixture()
  const vault = open()
  const first = vault.freeze(historical)
  const kept = vault.freeze({ ...historical, ...other, sourceId: 'videoTasks/task-2' })
  for (const fields of [other, { profileId: 'q' }, { apiKey: 'changed' }]) {
    expect(() => vault.freeze({ ...historical, ...fields })).toThrow(/^CREDENTIAL_UNAVAILABLE$/)
  }
  expect(vault.freeze(historical)).toEqual(first)
  safeStorage.isEncryptionAvailable = () => false
  vault.forget(scope)
  safeStorage.isEncryptionAvailable = () => true
  expect(vault.freeze(historical).credentialRef).not.toBe(first.credentialRef)
  expect(() => vault.resolve({ ...scope, ...first })).toThrow('CREDENTIAL_UNAVAILABLE')
  expect(vault.resolve({ ...other, ...kept })).toBe(key)
})

it('rolls back failed freezes and preserves the active temporary account', () => {
  const { open, safeStorage } = fixture()
  const vault = open()
  expect(() => vault.freeze({ ...historical, sourceId: ' ' })).toThrow('CREDENTIAL_REQUIRED')
  safeStorage.isEncryptionAvailable = () => false
  const active = vault.save({ ...scope, apiKey: 'temporary' })
  safeStorage.isEncryptionAvailable = () => true
  const decrypt = safeStorage.decryptString
  safeStorage.decryptString = () => { throw new Error(key) }
  expect(() => vault.freeze(historical)).toThrow(/^CREDENTIAL_UNAVAILABLE$/)
  safeStorage.decryptString = decrypt
  expect(vault.freeze({ ...historical, apiKey: 'retry' }).persistent).toBe(true)
  expect(vault.latest(scope)).toEqual(active)
})

it.each(['unavailable', 'basic_text', 'unknown', 'error'])('keeps %s storage in memory only', backend => {
  const { open, filename, safeStorage } = fixture()
  safeStorage.isEncryptionAvailable = () => backend !== 'unavailable'
  safeStorage.getSelectedStorageBackend = () => {
    if (backend === 'error') throw new Error('denied')
    return backend
  }
  const vault = open()
  expect(() => vault.freeze(historical)).toThrow('CREDENTIAL_UNAVAILABLE')
  const saved = vault.save({ ...scope, apiKey: key })
  expect(saved.persistent).toBe(false)
  expect(vault.latest(scope)).toEqual(saved)
  expect(vault.resolve({ ...scope, ...saved })).toBe(key)
  vault.close()
  expect(() => vault.resolve({ ...scope, ...saved })).toThrow()
  expect(open().latest(scope)).toBeNull()
  expect(existsSync(filename)).toBe(false)
})

it('rolls back a failed readback without exposing provider errors', () => {
  const { open, safeStorage } = fixture()
  const vault = open()
  const saved = vault.save({ ...scope, apiKey: 'old' })
  const decrypt = safeStorage.decryptString
  safeStorage.decryptString = () => { throw new Error(key) }
  expect(() => vault.save({ ...scope, apiKey: key })).toThrow(/^CREDENTIAL_UNAVAILABLE$/)
  safeStorage.decryptString = decrypt
  expect(vault.latest(scope)).toEqual(saved)
})

it('rejects an unchanged plaintext buffer before handing it to SQLite', () => {
  const { open, safeStorage, filename } = fixture()
  safeStorage.encryptString = value => Buffer.from(value)
  safeStorage.decryptString = data => data.toString()
  expect(() => open().save({ ...scope, apiKey: key })).toThrow('CREDENTIAL_UNAVAILABLE')
  expect(existsSync(filename)).toBe(false)
  expect(() => open().freeze(historical)).toThrow('CREDENTIAL_UNAVAILABLE')
  expect(readFileSync(filename).includes(key)).toBe(false)
})

it('rejects an encryption provider that leaves the historical key visible', () => {
  const { open, safeStorage } = fixture()
  const encrypt = safeStorage.encryptString
  const decrypt = safeStorage.decryptString
  safeStorage.encryptString = value => Buffer.concat([encrypt(value), Buffer.from(key)])
  safeStorage.decryptString = data => decrypt(data.subarray(0, -key.length))
  expect(() => open().freeze(historical)).toThrow('CREDENTIAL_UNAVAILABLE')
})

it.each(['win32', 'darwin'])('does not require Linux backend selection on %s', platform => {
  const { open, safeStorage } = fixture()
  safeStorage.getSelectedStorageBackend = () => 'unknown'
  expect(open(platform).save({ ...scope, apiKey: key }).persistent).toBe(true)
})

it('keeps a temporary version available by reference after a persistent replacement', () => {
  const { open, safeStorage } = fixture()
  const vault = open()
  safeStorage.isEncryptionAvailable = () => false
  const original = vault.save({ ...scope, apiKey: key })
  safeStorage.isEncryptionAvailable = () => true
  const replacement = vault.save({ ...scope, apiKey: 'replacement' })
  expect(vault.latest(scope)).toEqual(replacement)
  expect(vault.resolve({ ...scope, ...original })).toBe(key)
})

it('rejects reassigned ciphertext even for versions of the same profile', () => {
  const { open, filename } = fixture()
  const vault = open()
  vault.save({ ...scope, apiKey: 'old' })
  vault.save({ ...scope, apiKey: key })
  vault.close()
  const db = new DatabaseSync(filename)
  try {
    db.exec('UPDATE credentials SET ciphertext = (SELECT ciphertext FROM credentials ORDER BY id LIMIT 1)')
  } finally {
    db.close()
  }
  expect(() => open().latest(scope)).toThrow('CREDENTIAL_UNAVAILABLE')
})

it('forgets all versions in only the disconnected scope even if encryption becomes unavailable', () => {
  const { open, safeStorage } = fixture()
  const vault = open()
  const saved = vault.save({ ...scope, apiKey: key })
  const kept = vault.save({ ...other, apiKey: key })
  safeStorage.isEncryptionAvailable = () => false
  const volatile = vault.save({ ...scope, apiKey: 'temporary' })
  vault.forget(scope)
  safeStorage.isEncryptionAvailable = () => true
  expect(vault.latest(scope)).toBeNull()
  for (const record of [saved, volatile]) expect(() => vault.resolve({ ...scope, ...record })).toThrow()
  expect(vault.latest(other)).toEqual(kept)
})

it('rejects non-origin URLs and invalid credentials', () => {
  const vault = fixture().open()
  for (const fields of [{ origin: scope.origin + '/path' }, { origin: 'file://local' }, { profileId: '' }, { apiKey: ' ' }]) {
    expect(() => vault.save({ ...scope, apiKey: key, ...fields })).toThrow('CREDENTIAL_REQUIRED')
  }
})

it('does not reactivate an older persistent account when a temporary replacement expires', () => {
  const { open, safeStorage } = fixture()
  const vault = open()
  const first = vault.save({ ...scope, apiKey: key })
  safeStorage.isEncryptionAvailable = () => false
  vault.save({ ...scope, apiKey: 'temporary' })
  vault.close()
  safeStorage.isEncryptionAvailable = () => true
  const reopened = open()
  expect(reopened.latest(scope)).toBeNull()
  expect(reopened.resolve({ ...scope, ...first })).toBe(key)
  const replacement = reopened.save({ ...scope, apiKey: 'replacement' })
  expect(reopened.latest(scope)).toEqual(replacement)
})

const { createConnection } = createRequire(import.meta.url)('../../../electron/workbench/connection.cjs')

it.each(['disconnect', 'storage unavailable'])('never saves a pending Windows login after %s', async reason => {
  const vault = fixture().open()
  const save = vi.spyOn(vault, 'save')
  let release!: () => void, fail!: (error: Error) => void, waiting!: () => void
  const ready = new Promise<void>((resolve, reject) => { release = resolve; fail = reject })
  const started = new Promise<void>(resolve => { waiting = resolve })
  const connection = createConnection({ vault, revoke() {},
    request: async () => Response.json({ data: [{ id: 'mock' }] }),
    waitForProfileStorage() { waiting(); return ready },
  })
  const pending = connection.connect(key)
  await started
  expect(save).not.toHaveBeenCalled()
  if (reason === 'disconnect') {
    connection.disconnect()
    release()
  } else fail(Error('CREDENTIAL_UNAVAILABLE'))
  await expect(pending).rejects.toThrow(reason === 'disconnect' ? 'STALE_PROFILE' : 'CREDENTIAL_UNAVAILABLE')
  expect(save).not.toHaveBeenCalled()
  expect(connection.status()).toBeNull()
})
it('cancels a pending Windows profile import without touching the current account or retry', async () => {
  const vault = fixture().open()
  const save = vi.spyOn(vault, 'save')
  let release!: () => void, waiting!: () => void
  const ready = new Promise<void>(resolve => { release = resolve })
  const started = new Promise<void>(resolve => { waiting = resolve })
  const waitForProfileStorage = vi.fn().mockResolvedValue(undefined)
  const connection = createConnection({ vault, revoke() {}, waitForProfileStorage,
    request: async () => Response.json({ data: [{ id: 'mock' }] }),
  })
  await connection.connect(key)
  const original = connection.accountSignal()
  waitForProfileStorage.mockImplementationOnce(() => { waiting(); return ready })
  const pending = connection.importProfile('discard-this-key')
  await started
  expect(connection.cancelConnect()).toBe(true)
  expect(connection.cancelConnect()).toBe(false)
  expect(waitForProfileStorage.mock.calls[1][0].aborted).toBe(true)
  expect(original.aborted).toBe(false)
  expect(save).toHaveBeenCalledTimes(1)
  await connection.connect('retry-new-key')
  release()
  await expect(pending).rejects.toThrow('CONNECTION_CANCELLED')
  expect(connection.cancelConnect()).toBe(false)
  expect(save).toHaveBeenCalledTimes(2)
  expect(connection.status().mask).toBe('••••-key')
})
const h3Task = {
  localId: 'local-123',
  remoteId: 'video_123',
  profileId: 'old',
  apiKey: key,
}

it('queries only a matching H3 task on the fixed site, even after restart', async () => {
  const { open, filename } = fixture()
  const calls: string[] = []
  const request = async (url: string, init: RequestInit) => {
    calls.push(url)
    expect(init).toMatchObject({
      method: 'GET',
      redirect: 'error',
      credentials: 'omit',
      headers: { Authorization: 'Bearer ' + key },
    })
    return Response.json({
      status: 'in_progress',
      progress: 37,
      error: key,
      headers: { secret: key },
    })
  }
  const vault = open()
  const profile = { profileId: 'workbench', origin: 'https://vip.aittco.com' }
  vault.save({ ...profile, apiKey: key })
  for (const store of [vault, null]) {
    const c = createConnection({
      vault: store ?? open(),
      request,
      revoke() {},
    })
    await expect(c.pollH3(h3Task)).resolves.toEqual({
      status: 'running',
      progress: 37,
    })
    c.close()
  }
  expect(calls).toEqual(Array(2).fill(profile.origin + '/v1/videos/video_123'))
  const db = new DatabaseSync(filename)
  try {
    expect(db.prepare('SELECT count(*) AS n FROM frozen_sources').get()?.n).toBe(1)
  } finally {
    db.close()
  }
})

it('rejects mismatched accounts, forged request fields and stale H3 responses', async () => {
  const vault = fixture().open()
  let calls = 0
  const c = createConnection({
    vault,
    revoke() {},
    request: async () => {
      calls++
      return Response.json({ status: 'completed' })
    },
  })
  await expect(c.pollH3(h3Task)).rejects.toThrow('NO_CREDENTIAL')
  vault.save({
    profileId: 'workbench',
    origin: 'https://vip.aittco.com',
    apiKey: key,
  })
  await expect(c.pollH3({ ...h3Task, apiKey: 'other' })).rejects.toThrow('PROFILE_MISMATCH')
  for (const patch of [
    { remoteId: '..' },
    { remoteId: 'a/b' },
    { url: 'https://invalid.test' },
    { credentialRef: 'fake' },
    { method: 'POST' },
  ]) {
    await expect(c.pollH3({ ...h3Task, ...patch })).rejects.toThrow('BAD_REQUEST')
  }
  expect(calls).toBe(0)
  const pending = c.pollH3(h3Task)
  c.disconnect()
  await expect(pending).rejects.toThrow('STALE_PROFILE')
  expect(calls).toBe(1)
})

it.each([
  [401, 'UNAUTHORIZED'],
  [403, 'FORBIDDEN'],
  [429, 'RATE_LIMITED'],
  [302, 'NETWORK_ERROR'],
  [200, 'BAD_VIDEO'],
])('discards H3 upstream error bodies (%i)', async (status, code) => {
  const vault = fixture().open()
  vault.save({
    profileId: 'workbench',
    origin: 'https://vip.aittco.com',
    apiKey: key,
  })
  const c = createConnection({
    vault,
    revoke() {},
    request: async () => Response.json({ id: 'other', status: 'completed', error: key }, { status }),
  })
  await expect(c.pollH3(h3Task)).rejects.toEqual(Error(code))
})

it('recovers H3 with the original key across restart, account change and disconnect', async () => {
  const { open } = fixture()
  const profile = { profileId: 'workbench', origin: 'https://vip.aittco.com' }
  const urls: string[] = []
  const request = async (url: string, init: RequestInit) => {
    expect(init).toMatchObject({
      method: 'GET',
      redirect: url.endsWith('/content') ? 'manual' : 'error',
      credentials: 'omit',
      headers: { Authorization: 'Bearer ' + key },
    })
    urls.push(url)
    return url.endsWith('/content')
      ? new Response(new Uint8Array([0, 0, 0, 12, 102, 116, 121, 112, 105, 115, 111, 109]))
      : Response.json({ status: 'completed' })
  }
  const first = open()
  first.save({ ...profile, apiKey: key })
  const manual = createConnection({ vault: first, request, revoke() {} })
  await manual.pollH3(h3Task)
  manual.close()
  const vault = open()
  vault.save({ ...profile, apiKey: 'different-key' })
  const c = createConnection({ vault, request, revoke() {} })
  await expect(c.resumeH3({ ...h3Task, apiKey: 'different-key' })).rejects.toThrow('PROFILE_MISMATCH')
  await expect(c.resumeH3(h3Task)).resolves.toMatchObject({ status: 'succeeded' })
  c.disconnect()
  const file = await c.downloadH3(h3Task)
  expect(file.mime).toBe('video/mp4')
  expect(file.bytes.byteLength).toBe(12)
  expect(c.status()).toBeNull()
  const url = profile.origin + '/v1/videos/video_123'
  expect(urls).toEqual([url, url, url + '/content'])
})

it.each([
  [() => Response.redirect('https://external.invalid/file'), 'VIDEO_REDIRECT'],
  [() => new Response('private', { headers: { 'content-type': 'video/mp4' } }), 'BAD_CONTENT'],
  [() => new Response('private', { headers: { 'content-length': '999999999' } }), 'VIDEO_TOO_LARGE'],
  [() => new Response('private', { status: 401 }), 'UNAUTHORIZED'],
  [() => new Response('private', { status: 404 }), 'VIDEO_NOT_FOUND'],
])('rejects unsafe downloads without exposing response data (%s)', async (request, code) => {
  const c = createConnection({ vault: fixture().open(), request, revoke() {} })
  await expect(c.downloadH3(h3Task)).rejects.toEqual(Error(code))
})

it('cancels oversized streamed H3 downloads even without a content length', async () => {
  let canceled = false
  const block = new Uint8Array(1024 * 1024)
  const request = async () =>
    new Response(
      new ReadableStream({
        pull(controller) {
          controller.enqueue(block)
        },
        cancel() {
          canceled = true
        },
      }),
    )
  const c = createConnection({ vault: fixture().open(), request, revoke() {} })
  await expect(c.downloadH3(h3Task)).rejects.toThrow('VIDEO_TOO_LARGE')
  expect(canceled).toBe(true)
})

it('seals a task for offline recovery without exposing the key or relying on the current login', async () => {
  const { open } = fixture()
  const vault = open()
  const scope = { profileId: 'workbench', origin: 'https://vip.aittco.com' }
  vault.save({ ...scope, apiKey: key })
  const calls: string[] = []
  const request = async (_url: string, init: RequestInit) => {
    calls.push(new Headers(init.headers).get('authorization')!)
    return Response.json({ status: 'queued' })
  }
  const c = createConnection({ vault, request, revoke() {} })
  await expect(c.sealH3({ ...h3Task, apiKey: 'not-mine' })).rejects.toThrow('PROFILE_MISMATCH')
  const sealedH3 = await c.sealH3(h3Task)
  expect(sealedH3).not.toContain(key)
  expect(calls).toEqual([])
  const { apiKey, ...ids } = h3Task
  const bound = { ...ids, sealedH3 }
  c.disconnect()
  c.close()
  const restored = createConnection({ vault: open(), request, revoke() {} })
  for (const patch of [
    { remoteId: 'other' },
    { localId: 'other' },
    { profileId: 'other' },
    { sealedH3: 'v1:AAAA' },
  ]) {
    await expect(restored.resumeH3({ ...bound, ...patch })).rejects.toThrow('CREDENTIAL_UNAVAILABLE')
  }
  await expect(restored.resumeH3({ ...bound, apiKey })).rejects.toThrow('BAD_REQUEST')
  await expect(restored.pollH3(bound)).rejects.toThrow('NO_CREDENTIAL')
  await expect(restored.resumeH3(bound)).resolves.toMatchObject({ status: 'queued' })
  expect(calls).toEqual(['Bearer ' + key])
})

it('refuses to return a sealed task if the system cannot read it back', async () => {
  const { open, safeStorage } = fixture()
  const vault = open()
  vault.save({ profileId: 'workbench', origin: 'https://vip.aittco.com', apiKey: key })
  const c = createConnection({ vault, revoke() {} })
  const decrypt = safeStorage.decryptString
  safeStorage.decryptString = (bytes) => {
    const value = decrypt(bytes)
    return value.includes('h3-task-v1') ? 'damaged' : value
  }
  await expect(c.sealH3(h3Task)).rejects.toThrow('CREDENTIAL_UNAVAILABLE')
})

it('protects new H3 submissions offline before and after the remote ID is known', async () => {
  const { open, safeStorage } = fixture()
  const vault = open()
  const c = createConnection({
    vault,
    request: async () => {
      throw Error('unexpected')
    },
    revoke() {},
  })
  await expect(c.protectH3({ ...h3Task, remoteId: null })).resolves.toBeNull()
  const sealed = await c.protectH3(h3Task)
  expect(sealed).toMatch(/^v1:/)
  expect(sealed).not.toContain(key)
  expect(c.status()).toBeNull()
  safeStorage.isEncryptionAvailable = () => false
  await expect(c.protectH3({ ...h3Task, remoteId: null })).rejects.toThrow('CREDENTIAL_UNAVAILABLE')
})

it('only reauthorizes the exact task after an authenticated GET and rejects stale responses', async () => {
  const vault = fixture().open()
  const scope = { profileId: 'workbench', origin: 'https://vip.aittco.com' }
  const { apiKey, ...ids } = h3Task
  let reply: Response
  const c = createConnection({
    vault,
    revoke() {},
    request: async (url: string, init: RequestInit) => {
      expect(url).toBe(scope.origin + '/v1/videos/' + ids.remoteId)
      expect(init).toMatchObject({
        method: 'GET',
        redirect: 'error',
        headers: { Authorization: 'Bearer ' + key },
      })
      return reply
    },
  })
  await expect(c.reauthorizeH3(ids)).rejects.toThrow('NO_CREDENTIAL')
  vault.save({ ...scope, apiKey })
  await expect(c.reauthorizeH3({ ...ids, url: 'https://example.test' })).rejects.toThrow('BAD_REQUEST')
  for (const id of [undefined, 'wrong']) {
    reply = Response.json({ id, status: 'in_progress' })
    await expect(c.reauthorizeH3(ids)).rejects.toThrow('BAD_VIDEO')
  }
  reply = new Response('private', { status: 403 })
  await expect(c.reauthorizeH3(ids)).rejects.toThrow('FORBIDDEN')
  reply = Response.json({ id: ids.remoteId, status: 'completed' })
  const sealedH3 = await c.reauthorizeH3(ids)
  expect(sealedH3).toMatch(/^v1:/)
  reply = Response.json({ id: ids.remoteId, status: 'completed' })
  const pending = c.reauthorizeH3(ids)
  c.disconnect()
  await expect(pending).rejects.toThrow('STALE_PROFILE')
  reply = Response.json({ id: ids.remoteId, status: 'completed' })
  await expect(c.resumeH3({ ...ids, sealedH3 })).resolves.toMatchObject({ status: 'succeeded' })
})

const post = {
  localId: h3Task.localId, profileId: h3Task.profileId, apiKey: key,
  payload: { model: 'MiniMax-H3', prompt: 'private scene', seconds: 6, metadata: { resolution: '768P', ratio: '16:9' } },
}
const lookup = { localId: post.localId, profileId: post.profileId }

it('reserves H3 before dispatch and restores only the bound encrypted receipt across restarts', async () => {
  const { open, filename } = fixture()
  let calls = 0
  const request = async (url: string, init: RequestInit) => {
    calls++
    expect(url).toBe('https://vip.aittco.com/v1/videos')
    expect(init).toMatchObject({ method:'POST', redirect:'error', credentials:'omit', headers:{Authorization:'Bearer '+key} })
    expect(JSON.parse(String(init.body))).toEqual(post.payload)
    return Response.json({id:'remote-123',status:'in_progress', secret:'ignored'})
  }
  const c = createConnection({ vault:open(), request, revoke() {} })
  const result = c.submitH3(post)
  await expect(c.submitH3(post)).rejects.toThrow('H3_RESULT_UNKNOWN')
  expect(await result).toEqual({remoteTaskId:'remote-123',status:'running'})
  c.close()
  const c2 = createConnection({ vault:open(), request, revoke() {} })
  expect(await c2.h3Receipt(lookup)).toBe('remote-123')
  expect(await c2.h3Receipt({...lookup,profileId:'another'})).toBeNull()
  await expect(c2.submitH3(post)).rejects.toThrow('H3_RESULT_UNKNOWN')
  expect(calls).toBe(1)
  for (const value of [key, 'private scene', 'remote-123']) expect(readFileSync(filename).includes(value)).toBe(false)
})

it.each([408,502,400,200,302,0])('classifies H3 status %i without leaking or retrying', async status => {
  const { open } = fixture()
  let calls = 0
  const c = createConnection({ vault:open(), revoke() {}, request:async () => {
    calls++
    if (!status) throw Error(key)
    return Response.json({id:'../unsafe',error:key},{status})
  } })
  const result = c.submitH3(post)
  if (status === 400) expect(await result).toEqual({rejected:400})
  else await expect(result).rejects.toThrow('H3_RESULT_UNKNOWN')
  await expect(c.submitH3(post)).rejects.toThrow('H3_RESULT_UNKNOWN')
  expect(calls).toBe(1)
})

it('rejects arbitrary targets and malformed media, rebuilds multipart and aborts only the selected upload', async () => {
  const { open } = fixture()
  const file = { field:'reference_video', name:'item.mp4', mime:'video/mp4', bytes:new Uint8Array([1,2]) }
  let signal: AbortSignal | undefined
  let form: FormData | undefined
  const c = createConnection({ vault:open(), revoke() {}, request:async (_:string, init:RequestInit) => {
    signal = init.signal!
    form = init.body as FormData
    return new Promise((_,reject) => signal!.addEventListener('abort',()=>reject(Error(key))))
  } })
  for (const bad of [{url:'https://other.test'}, {files:[{...file, field:'model'}]}, {payload:{...post.payload,model:'other'}},
    {payload:{...post.payload,metadata:{...post.payload.metadata,content:[{type:'image_url',image_url:{url:'https://other.test'}}]}}}]) {
    await expect(c.submitH3({...post,...bad})).rejects.toThrow('BAD_REQUEST')
  }
  expect(signal).toBeUndefined()
  const pending = c.submitH3({...post, files:[file]})
  expect(form?.get('seconds')).toBe('6')
  expect(form?.get('reference_video')).toMatchObject({name:'item.mp4',size:2})
  c.cancelH3('other')
  expect(signal?.aborted).toBe(false)
  c.cancelH3(post.localId)
  expect(signal?.aborted).toBe(true)
  await expect(pending).rejects.toThrow('H3_RESULT_UNKNOWN')
})

it('fails closed before dispatch on a full disk, but returns an accepted ID if receipt storage fails', async () => {
  const { open } = fixture()
  let calls = 0
  const vault = open()
  const c = createConnection({ vault, revoke() {}, request:async () => {
    calls++
    return Response.json({id:'accepted'})
  } })
  const reserve = vault.reserveH3
  vault.reserveH3 = () => { throw Error('disk full') }
  await expect(c.submitH3(post)).rejects.toThrow('H3_STORAGE_FAILED')
  expect(calls).toBe(0)
  vault.reserveH3 = reserve
  vault.saveReceipt = () => { throw Error('disk full') }
  expect(await c.submitH3(post)).toMatchObject({remoteTaskId:'accepted'})
  expect(calls).toBe(1)
})

it('expires encrypted H3 receipts without releasing the local submission guard', () => {
  const { open, filename } = fixture()
  const vault = open()
  vault.reserveH3(post.localId)
  vault.saveReceipt(lookup,'job-2')
  const db = new DatabaseSync(filename)
  try {
    db.exec('UPDATE h3_submissions SET created=0')
    expect(vault.h3Receipt(lookup)).toBeNull()
    expect(vault.reserveH3(post.localId)).toBe(false)
    expect(db.prepare('SELECT receipt FROM h3_submissions').get()?.receipt).toBeNull()
  } finally { db.close() }
})

it('pins a masked H3 selection to one login and seals the dispatched key even when the account changes', async () => {
  const { open } = fixture()
  const sent: string[] = []
  let finish!: (r:Response) => void
  const c = createConnection({vault:open(),revoke(){},request:async (url:string, init:RequestInit) => {
    if (url.endsWith('/models')) return Response.json({data:[{id:'MiniMax-H3'}]})
    sent.push(new Headers(init.headers).get('Authorization')!)
    if (init.method === 'POST') return new Promise(resolve => {finish=resolve})
    return Response.json({id:'accepted',status:'queued'})
  }})
  await expect(c.h3Account()).rejects.toThrow('NO_CREDENTIAL')
  await c.connect(key)
  const selection = await c.h3Account()
  expect(Object.keys(selection).sort()).toEqual(['accountId','mask'])
  expect(selection.mask).toBe('••••1234')
  expect(await c.h3Account()).toEqual(selection)
  const choice = {localId:post.localId, profileId:'workbench', accountId:selection.accountId, payload:post.payload}
  await expect(c.submitH3({...choice,apiKey:key})).rejects.toThrow('BAD_REQUEST')
  await expect(c.submitH3({...choice,profileId:'other'})).rejects.toThrow('BAD_REQUEST')
  const pending = c.submitH3(choice)
  await c.connect('new-test-key-6789')
  await expect(c.submitH3({...choice,localId:'later'})).rejects.toThrow('STALE_PROFILE')
  finish(Response.json({id:'accepted'}))
  const result = await pending
  expect(result.sealedH3).toMatch(/^v1:/)
  expect(JSON.stringify(result)).not.toContain(key)
  const next = await c.h3Account()
  expect(next.accountId).not.toBe(selection.accountId)
  c.disconnect()
  await expect(c.submitH3({...choice,localId:'later',accountId:next.accountId})).rejects.toThrow('STALE_PROFILE')
  await c.resumeH3({localId:post.localId,profileId:'workbench',remoteId:'accepted',sealedH3:result.sealedH3})
  expect(sent).toEqual(['Bearer '+key,'Bearer '+key])
})

it('does not offer a memory-only workbench login for billable H3 tasks', async () => {
  const {open,safeStorage} = fixture()
  safeStorage.isEncryptionAvailable = () => false
  const c = createConnection({vault:open(), revoke(){}, request:async () => Response.json({data:[]})})
  await c.connect(key)
  await expect(c.h3Account()).rejects.toThrow('CREDENTIAL_UNAVAILABLE')
})

const imageFields = {model:'gpt-image-2',prompt:'river',size:'1024x1024',output_format:'png',moderation:'auto'}
it('pins image generation to a separate selection, fixed route and sanitized response', async () => {
  const { open } = fixture()
  let calls = 0
  const c = createConnection({vault:open(),revoke(){},request:async (url:string, init:RequestInit) => {
    if (url.endsWith('/models')) return Response.json({data:[{id:'gpt-image-2'}]})
    calls++
    expect(url).toBe('https://vip.aittco.com/v1/images/generations')
    expect(init).toMatchObject({method:'POST',redirect:'error',credentials:'omit'})
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer '+key)
    expect(JSON.parse(String(init.body))).toEqual({...imageFields,response_format:'b64_json'})
    return Response.json({data:[{b64_json:'YWJj',secret:key}],secret:key})
  }})
  await c.connect(key)
  const account = await c.imageAccount()
  const job = {localId:'img1',accountId:account.accountId,fields:imageFields}
  await expect(c.submitImage({...job,accountId:(await c.h3Account()).accountId})).rejects.toThrow('STALE_PROFILE')
  for(const bad of [{url:'https://other.invalid'}, {apiKey:key}, {fields:{...imageFields,model:'other'}},
    {fields:{...imageFields,headers:{}}}, {files:[{field:'mask',mime:'image/png',bytes:new Uint8Array([1])}]}]) {
    await expect(c.submitImage({...job,...bad})).rejects.toThrow('BAD_REQUEST')
  }
  expect(await c.submitImage(job)).toEqual({b64:'YWJj',partial:false})
  await c.connect('changed-account-key')
  await expect(c.submitImage({...job,localId:'img2'})).rejects.toThrow('STALE_PROFILE')
  expect(calls).toBe(1)
})

it('preserves multipart image order and mask and reads split SSE previews', async () => {
  const { open } = fixture()
  const c = createConnection({vault:open(),revoke(){},request:async (url:string, init:RequestInit) => {
    if (url.endsWith('/models')) return Response.json({data:[]})
    expect(url).toBe('https://vip.aittco.com/v1/images/edits')
    const form = init.body as FormData
    expect(form.getAll('image[]').map(x => (x as File).size)).toEqual([1,2])
    expect((form.get('mask') as File).size).toBe(3)
    const events = [{type:'image_edit.partial_image',b64_json:'YQ==',partial_image_index:0},{type:'image_edit.completed',b64_json:'Yg=='}]
    return new Response(new ReadableStream({start(controller) {
      for (const event of events) {
        controller.enqueue(Buffer.from('da'))
        controller.enqueue(Buffer.from('ta: '+JSON.stringify(event)+'\r\n\r\n'))
      }
      controller.close()
    }}),{headers:{'content-type':'text/event-stream'}})
  }})
  await c.connect(key)
  const {accountId} = await c.imageAccount()
  const files = ['image[]','image[]','mask'].map((field,i)=>({field,mime:'image/png',bytes:new Uint8Array(i+1)}))
  expect(await c.submitImage({localId:'edit',accountId,fields:imageFields,files})).toEqual({b64:'YQ==',partial:true,index:0})
  expect(await c.nextImage('edit')).toEqual({b64:'Yg==',partial:false})
  await expect(c.nextImage('edit')).rejects.toThrow('BAD_REQUEST')
})

it('cancels only the selected image, never replays an ambiguous POST or forwards remote error bodies',async () => {
  const {open}=fixture()
  let calls=0
  const c=createConnection({vault:open(),revoke(){},request:async(url:string,init:RequestInit)=>{
    if(url.endsWith('/models')) return Response.json({data:[]})
    calls++
    if(calls === 1) return new Promise((_,reject)=>init.signal!.addEventListener('abort',()=>reject(Error(key))))
    return new Response(key,{status:502})
  }})
  await c.connect(key)
  const {accountId}=await c.imageAccount()
  const job={localId:'cancel',accountId,fields:imageFields}
  const pending=c.submitImage(job)
  await expect(c.submitImage(job)).rejects.toThrow('IMAGE_RESULT_UNKNOWN')
  c.cancelImage('cancel')
  await expect(pending).rejects.toThrow('IMAGE_RESULT_UNKNOWN')
  await expect(c.submitImage({...job,localId:'other'})).rejects.toThrow('IMAGE_RESULT_UNKNOWN')
  expect(calls).toBe(2)
})

function geminiJob(model:string, accountId:string, imageSize='4K') {
  const payload = {
    contents:[{parts:[{text:'river'},{inlineData:{mimeType:'image/png',data:'YWJj'}}]}],
    generationConfig:{responseModalities:['IMAGE'],imageConfig:{aspectRatio:'16:9',imageSize}},
  }
  return {localId:'gemini-'+imageSize, accountId, fields:{model,payload}}
}

it.each([
  ['gemini-3-pro-image-preview','/v1beta/models/gemini-3-pro-image-preview:generateContent'],
  ['nano-banana-2.1-L','/v1beta/models/gemini-nano-banana-2.1:generateContent'],
  ['gemini-nano-banana-3-offical','/nano-banana/v1beta/models/gemini-nano-banana-3-offical:generateContent'],
  ['gemini-nano-banana-3','/routek-banana3/v1beta/models/gemini-nano-banana-3:generateContent'],
])('locks native %s to its registered site path, preserves image types and never forwards secrets',async (model,path)=>{
  const {open}=fixture()
  const sent: {url:string;init:RequestInit}[]=[]
  const c=createConnection({vault:open(),revoke(){},request:async(url:string,init:RequestInit)=>{
    if(url.endsWith('/models')) return Response.json({data:[]})
    sent.push({url,init})
    return Response.json({secret:key,candidates:[{content:{parts:[
      {text:key},{inlineData:{mimeType:'image/png',data:'YWJj'}},
      {inline_data:{mime_type:'image/jpeg',data:'ZGVm'}},
    ]}}]})
  }})
  await c.connect(key)
  const {accountId}=await c.imageAccount()
  const plugin=model.startsWith('gemini-nano-banana-3')
  for (const size of plugin ? ['1K','2K','4K','8K'] : ['1K','2K','4K']) {
    const job=geminiJob(model,accountId,size)
    if(plugin) {
      Object.assign(job.fields.payload.generationConfig,{thinkingConfig:{thinkingLevel:'minimal'}})
      Object.assign(job.fields.payload,{tools:[{googleSearch:{}}],transparentBackground:true,background:'transparent'})
      if(size!=='8K') Object.assign(job.fields.payload,{layer_decomposition:true,layer_decomposition_options:{}})
    }
    expect(await c.submitImage(job)).toEqual({images:[{mime:'image/png',b64:'YWJj'},{mime:'image/jpeg',b64:'ZGVm'}],partial:false})
    const req=sent.at(-1)!
    expect(req.url).toBe('https://vip.aittco.com'+path)
    expect(req.init).toMatchObject({method:'POST',redirect:'error',credentials:'omit'})
    expect(new Headers(req.init.headers).get('authorization')).toBe('Bearer '+key)
    expect(JSON.parse(String(req.init.body))).toEqual(job.fields.payload)
  }
})

it('rejects unsupported Gemini fields, remote references, stale accounts and untrusted responses',async()=>{
  const {open}=fixture()
  let count=0
  const c=createConnection({vault:open(),revoke(){},request:async (url:string)=>{
    if(url.endsWith('/models')) return Response.json({data:[]})
    count++
    return Response.json({error:key,candidates:[{content:{parts:[{inlineData:{data:'https://other.invalid',mimeType:'image/png'}}]}}]})
  }})
  await c.connect(key)
  const {accountId}=await c.imageAccount()
  const job=geminiJob('gemini-3-pro-image-preview',accountId)
  const payload=job.fields.payload
  for(const extra of [{tools:[{googleSearch:{}}]}, {apiKey:key}, {contents:[{parts:[{text:'x'},{fileData:{fileUri:'https://other.invalid'}}]}]},
    {generationConfig:{...payload.generationConfig,thinkingConfig:{thinkingLevel:'high'}}}]) {
    await expect(c.submitImage({...job,fields:{...job.fields,payload:{...payload,...extra}}})).rejects.toThrow('BAD_REQUEST')
  }
  await expect(c.submitImage(geminiJob(job.fields.model,accountId,'8K'))).rejects.toThrow('BAD_REQUEST')
  const layered=geminiJob('gemini-nano-banana-3',accountId,'8K')
  Object.assign(layered.fields.payload,{layer_decomposition:true,layer_decomposition_options:{}})
  await expect(c.submitImage(layered)).rejects.toThrow('BAD_REQUEST')
  expect(count).toBe(0)
  await expect(c.submitImage(job)).rejects.toThrow('IMAGE_RESULT_UNKNOWN')
  await expect(c.submitImage(job)).rejects.toThrow('IMAGE_RESULT_UNKNOWN')
  c.disconnect()
  await expect(c.submitImage({...job,localId:'new'})).rejects.toThrow('STALE_PROFILE')
  expect(count).toBe(1)
})

const bananaRef = 'data:image/png;base64,YWJj'
const bananaFields = {model:'nano-banana-pro',prompt:'river',ratio:'16:9',tier:'4K',images:[bananaRef]}
async function bananaFixture(reply: (url:string, init:RequestInit)=>Response) {
  const {open}=fixture()
  const sent:{url:string;init:RequestInit}[]=[]
  const c=createConnection({vault:open(),revoke(){},request:async(url:string,init:RequestInit)=>{
    if(url.endsWith('/models')) return Response.json({data:[]})
    sent.push({url,init})
    return reply(url,init)
  }})
  await c.connect(key)
  const {accountId}=await c.imageAccount()
  return {c,sent,job:{localId:'banana',accountId,fields:bananaFields}}
}

it.each([
  ['nano-banana-pro-official-t3','nano-banana-pro-T3'],
  ['nano-banana-pro-better','nano-banana-pro-better'],
  ['nano-banana-2.1-T3','nano-banana-2.1-T3'],
  ['nano-banana-2.1-better','nano-banana-2.1-better'],
])('maps all T3 sizes for %s, keeping reference order on generations',async(model,base)=>{
  const {c,sent,job}=await bananaFixture(()=>Response.json({data:[{b64_json:'YWJj'}]}))
  for (const [tier,size] of [['1K','1376x768'],['2K','2752x1536'],['4K','5504x3072']]) {
    const images=tier==='1K'?[]:[bananaRef,'data:image/jpeg;base64,ZGVm']
    const result=await c.submitImage({...job,localId:tier,fields:{...bananaFields,model,tier,images}})
    expect(result.images).toEqual([{mime:'image/png',b64:'YWJj'}])
    const {url,init}=sent.at(-1)!
    expect(url).toBe('https://vip.aittco.com/v1/images/generations')
    expect(JSON.parse(String(init.body))).toEqual({model:base+(tier==='4K'?'-4K':''),size,imageSize:tier,
      aspectRatio:'16:9',aspect_ratio:'16:9',prompt:'river',n:1,
      ...(images.length?{image:images[0],reference_image:images[0],images,reference_images:images}:{})})
  }
})

it.each([['nano-banana-pro','nano-banana-pro',13],['nano-banana-2.1-V','nano-banana-2.1',9]] as const)(
  'uses the exact stable %s JSON route with no credentials on signed downloads',async(model,upstream,max)=>{
    const {c,sent,job}=await bananaFixture((url,init)=>{
      if(init.method==='POST') return Response.json({data:[{url:'https://visionary.beer/api/generations/job?sig=test'}]})
      if(url.includes('/api/generations/')) return Response.redirect('https://media.visionary.beer/media/output.webp?sig=next')
      return new Response(new Uint8Array([97,98,99]),{headers:{'content-type':'image/webp'}})
    })
    await expect(c.submitImage({...job,fields:{...bananaFields,model,images:Array(max+1).fill(bananaRef)}})).rejects.toThrow('BAD_REQUEST')
    for(const images of [[],Array(max).fill(bananaRef)]) {
      const result=await c.submitImage({...job,localId:'s'+images.length,fields:{...bananaFields,model,images}})
      expect(result).toEqual({partial:false,images:[{mime:'image/webp',b64:'YWJj'}]})
      const [post,first,second]=sent.splice(0)
      expect(post.url).toBe('https://vip.aittco.com/v1/images/'+(images.length?'edits':'generations'))
      expect(JSON.parse(String(post.init.body))).toEqual({model:upstream,prompt:'river',size:'16:9',resolution:'4K',...(images.length?{images}:{})})
      expect(first.url).toBe('https://visionary.beer/api/generations/job?sig=test')
      expect(second.url).toBe('https://media.visionary.beer/media/output.webp?sig=next')
      for (const read of [first,second]) {
        expect(read.init).toMatchObject({credentials:'omit',redirect:'manual'})
        expect(new Headers(read.init.headers).has('authorization')).toBe(false)
      }
    }
  })

it('rejects injected Banana fields and untrusted result redirects without replaying a billable request',async()=>{
  const {c,sent,job}=await bananaFixture((_,init)=>init.method==='POST' ?
    Response.json({data:[{url:'https://visionary.beer/api/generations/file'}]}) : Response.redirect('https://other.invalid/output'))
  for (const bad of [{tier:'8K'},{ratio:'custom'},{images:['https://other.invalid']},{url:'https://other.invalid'}, {apiKey:key},
    {images:['data:text/plain;base64,YQ==']},{model:'nano-banana-pro-T3-4K'}]) {
    await expect(c.submitImage({...job,fields:{...bananaFields,...bad}})).rejects.toThrow('BAD_REQUEST')
  }
  expect(sent).toHaveLength(0)
  await expect(c.submitImage(job)).rejects.toThrow('IMAGE_RESULT_UNKNOWN')
  await expect(c.submitImage(job)).rejects.toThrow('IMAGE_RESULT_UNKNOWN')
  expect(sent).toHaveLength(2)
})

it('imports once across restarts and keeps the prior encrypted account when storage fails', async () => {
  const { createConnection } = createRequire(import.meta.url)('../../../electron/workbench/connection.cjs')
  const { open, filename, safeStorage } = fixture()
  const login = { profileId: 'workbench', origin: 'https://vip.aittco.com' }
  const connect = (vault: ReturnType<typeof open>) => createConnection({ vault, revoke() {},
    request: async () => Response.json({ data: [{ id: 'gpt-6-astra' }] }),
  })
  const vault = open()
  const first = connect(vault)
  await expect(first.importProfile(key)).resolves.toMatchObject({ persistent: true })
  const saved = vault.latest(login)
  first.close()
  expect(readFileSync(filename).includes(key)).toBe(false)
  const reopened = open()
  const second = connect(reopened)
  await expect(second.importProfile(key)).resolves.toMatchObject({ persistent: true, unchanged: true })
  expect(reopened.latest(login)).toEqual(saved)
  safeStorage.isEncryptionAvailable = () => false
  await expect(second.importProfile('replacement')).rejects.toThrow('CREDENTIAL_UNAVAILABLE')
  expect(second.status()).toBeNull()
  safeStorage.isEncryptionAvailable = () => true
  expect(reopened.latest(login)).toEqual(saved)
  safeStorage.encryptString = () => Buffer.from('unreadable')
  await expect(second.importProfile('replacement')).rejects.toThrow('CREDENTIAL_UNAVAILABLE')
  expect(reopened.latest(login)).toEqual(saved)
  second.close()
  expect(open().latest(login)).toEqual(saved)
})

it('separates same-mask workspaces and rejects stale writes after replacement, restart and disconnect', async () => {
  const { createConnection } = createRequire(import.meta.url)('../../../electron/workbench/connection.cjs')
  const { open, filename, safeStorage } = fixture()
  const start = () => createConnection({ vault: open(), revoke() {},
    request: async () => Response.json({ data: [{ id: 'gpt-6-astra' }] }),
  })
  const data = { active: 't', projects: [{ id: 'p', name: 'private-project' }],
    tasks: [{ id: 't', project: 'p', draft: 'private-draft', turns: [] }] }
  const a = start()
  await a.connect(key)
  const first = a.openWorkspace()
  expect(first.data).toBeNull()
  expect(first.mediaPartition).toMatch(/^[a-f0-9]{64}$/)
  a.saveWorkspace(first.session, { ...data, tasks: [{ ...data.tasks[0], draft: `secret ${key}` }] })
  const clean = a.openWorkspace()
  expect(clean.data.tasks[0].draft).toBe('')
  expect(() => a.saveDraft(clean.session, 'other', 'draft')).toThrow('BAD_REQUEST')
  a.saveDraft(clean.session, 't', `secret ${key}`)
  const sanitized = a.openWorkspace()
  expect(sanitized.data.tasks[0].draft).toBe('')
  a.saveDraft(sanitized.session, 't', data.tasks[0].draft)
  expect(readFileSync(filename).includes('private-draft')).toBe(false)
  await a.connect('other-for-tests-1234')
  const other = a.openWorkspace()
  expect(other.data).toBeNull()
  expect(other.mediaPartition).not.toBe(first.mediaPartition)
  expect(() => a.saveWorkspace(clean.session, data)).toThrow('STALE_PROFILE')
  expect(() => a.saveDraft(sanitized.session, 't', 'late')).toThrow('STALE_PROFILE')
  expect(() => a.saveReply(sanitized.session, 't', {})).toThrow('STALE_PROFILE')
  await a.connect(key)
  const second = a.openWorkspace()
  expect(second.data).toEqual(data)
  expect(() => a.saveWorkspace(second.session, { ...data, credentialRef: 'bad' })).toThrow('BAD_REQUEST')
  expect(() => a.saveWorkspace(second.session, { ...data, active: 'missing' })).toThrow('BAD_REQUEST')
  for (const patch of [{ archived: true }, { archived: 0 }, { pinned: 'false' }, { unknown: true }]) {
    expect(() => a.saveWorkspace(second.session, { ...data, projects: [{ ...data.projects[0], ...patch }] })).toThrow('BAD_REQUEST')
  }
  for (const patch of [{ archived: true }, { archived: 'true' }, { title: ' ' }, { opened: -1 }, { unknown: true }]) {
    expect(() => a.saveWorkspace(second.session, { ...data, tasks: [{ ...data.tasks[0], ...patch }] })).toThrow('BAD_REQUEST')
  }
  a.close()
  const b = start()
  const reopened = b.openWorkspace()
  expect(reopened.data).toEqual(data)
  expect(reopened.mediaPartition).toBe(first.mediaPartition)
  expect(() => b.saveWorkspace(second.session, data)).toThrow('STALE_PROFILE')
  b.disconnect()
  expect(() => b.openWorkspace()).toThrow('NO_CREDENTIAL')
  await b.connect(key)
  const restored = b.openWorkspace()
  expect(restored.data).toEqual(data)
  safeStorage.encryptString = () => Buffer.from('broken')
  expect(() => b.saveWorkspace(restored.session, { ...data, projects: [{ id: 'p', name: 'changed' }] })).toThrow()
  expect(b.openWorkspace().data).toEqual(data)
})

it('migrates v1 atomically and leaves both encrypted histories untouched on draft edits', () => {
  const { workspaceStorage } = createRequire(import.meta.url)('../../../electron/workbench/workspaceStorage.cjs')
  const { safeStorage } = fixture()
  const db = new DatabaseSync(':memory:')
  onTestFinished(() => db.close())
  const store = () => workspaceStorage(db, safeStorage, scope, key)
  const data = { active: 'a', projects: [{ id: 'p', name: 'project' }], tasks: ['a','b'].map(id => ({
    id, project: 'p', draft: '', turns: [{ prompt: id, answer: id.repeat(100000), status: 'done', error: '' }],
  })) }
  store().write(data)
  const { owner } = db.prepare('SELECT owner FROM workspace_snapshots').get()!
  db.prepare('UPDATE workspace_snapshots SET sealed=?').run(safeStorage.encryptString(JSON.stringify({version: 1, owner, data})))
  db.exec('DELETE FROM workspace_histories')
  const session = store()
  expect(session.read()).toEqual(data)
  db.exec(`CREATE TRIGGER fail BEFORE UPDATE ON workspace_snapshots BEGIN SELECT RAISE(ABORT,'full'); END`)
  expect(() => session.writeDraft('a', 'draft')).toThrow('full')
  const rows = () => db.prepare('SELECT ref FROM workspace_histories ORDER BY ref').all()
  expect(rows()).toHaveLength(0)
  expect(store().read()).toEqual(data)
  db.exec('DROP TRIGGER fail')
  session.write(data)
  const initial = rows()
  expect(initial).toHaveLength(2)
  db.exec(`CREATE TRIGGER fail BEFORE UPDATE ON workspace_snapshots BEGIN SELECT RAISE(ABORT,'full'); END`)
  expect(() => session.writeDraft('a', 'failed')).toThrow('full')
  expect(store().read()).toEqual(data)
  db.exec('DROP TRIGGER fail')
  data.tasks[0].draft = 'draft'
  session.writeDraft('a', 'draft')
  expect(store().read()).toEqual(data)
  expect(rows()).toEqual(initial)
  data.tasks[0].turns[0].answer = 'new'
  session.write(data)
  expect(rows()).toHaveLength(2)
  expect(rows().filter(r => initial.some(i => i.ref === r.ref))).toHaveLength(1)
  expect(store().read()).toEqual(data)
  data.tasks[1].turns.push({ prompt: 'next', answer: '', status: 'running', error: '' })
  session.write(data)
  const patch = { count: 2, offset: 0, delta: '茶园', status: 'running', error: '' }
  for (const invalid of [{ count: 1 }, { offset: 2 }, { status: 'invalid' }, { prompt: 'bad' }, { delta: 1 }]) {
    expect(() => session.writeReply('b', { ...patch, ...invalid })).toThrow('BAD_REQUEST')
  }
  db.exec(`CREATE TRIGGER fail BEFORE UPDATE ON workspace_snapshots BEGIN SELECT RAISE(ABORT,'full'); END`)
  expect(() => session.writeReply('b', patch)).toThrow('full')
  expect(store().read()).toEqual(data)
  db.exec('DROP TRIGGER fail')
  session.writeReply('b', patch)
  expect(() => session.writeReply('b', patch)).toThrow('BAD_REQUEST')
  session.writeReply('b', { ...patch, offset: 2, delta: '晨雾', status: 'done' })
  expect(() => session.writeReply('b', { ...patch, offset: 4 })).toThrow('BAD_REQUEST')
  expect(store().read().tasks[1].turns.at(-1)).toMatchObject({ answer: '茶园晨雾', status: 'done' })
  expect(rows()).toHaveLength(2)
  db.exec('DELETE FROM workspace_histories')
  expect(() => store().read()).toThrow('CREDENTIAL_UNAVAILABLE')
})

it('retains v3 until the last task merges and rolls back a failed checkpoint across tasks', () => {
  const { workspaceStorage } = createRequire(import.meta.url)('../../../electron/workbench/workspaceStorage.cjs')
  const { safeStorage } = fixture()
  const db = new DatabaseSync(':memory:')
  onTestFinished(() => db.close())
  const store = () => workspaceStorage(db, safeStorage, scope, key)
  const data = { active: 'a', projects: [{ id: 'p', name: '项目' }], tasks: ['a', 'b'].map(id => ({
    id, project: 'p', draft: id, turns: [{ prompt: id, answer: '', status: 'running', error: '' }],
  })) }
  const session = store()
  session.write(data)
  function check(version: number, rows: number) {
    const sealed = db.prepare('SELECT sealed FROM workspace_snapshots').get()!.sealed as Uint8Array
    expect(JSON.parse(safeStorage.decryptString(Buffer.from(sealed))).version).toBe(version)
    expect(db.prepare('SELECT ref FROM workspace_histories').all()).toHaveLength(rows)
    expect(store().read()).toEqual(data)
  }
  function append(index: number, status = 'running') {
    const { id, turns: [turn] } = data.tasks[index]
    const delta = id + '🌱'
    session.writeReply(id, { count: 1, offset: turn.answer.length, delta, status, error: '' })
    turn.answer += delta
    turn.status = status
  }
  for (let i = 0; i < 32; i++) {
    append(0)
    if (i < 2) append(1)
  }
  data.tasks[0].draft = '新草稿'
  session.writeDraft('a', '新草稿')
  check(3, 36)
  db.exec(`CREATE TRIGGER fail BEFORE UPDATE ON workspace_snapshots BEGIN SELECT RAISE(ABORT,'full'); END`)
  expect(() => append(0)).toThrow('full')
  check(3, 36)
  db.exec('DROP TRIGGER fail')
  append(0)
  check(3, 4)
  append(0)
  append(1, 'done')
  check(3, 3)
  append(0, 'done')
  check(2, 2)
})

it('does not reserialize the growing answer to charge a new fragment', () => {
  const { workspaceStorage } = createRequire(import.meta.url)('../../../electron/workbench/workspaceStorage.cjs')
  const db = new DatabaseSync(':memory:')
  onTestFinished(() => db.close())
  const store = workspaceStorage(db, fixture().safeStorage, scope, key)
  const answer = 'x'.repeat(1024 * 1024) + '\ud83c'
  store.write({ active: 'a', projects: [{ id: 'p', name: 'project' }], tasks: [
    { id: 'a', project: 'p', draft: '', turns: [{ prompt: 'new', answer, status: 'running', error: '' }] },
  ] })
  const delta = '\udf31\n"茶'
  const spy = vi.spyOn(JSON, 'stringify')
  let longest = 0
  try {
    store.writeReply('a', { count: 1, offset: answer.length, delta, status: 'running', error: '' })
    longest = Math.max(...spy.mock.results.map(row => row.value.length))
  } finally { spy.mockRestore() }
  expect(longest).toBeLessThan(1024)
  expect(store.read().tasks[0].turns[0].answer).toBe(answer + delta)
})

it('charges split emoji, escaped text and error changes exactly at 16 MiB', () => {
  const { workspaceStorage } = createRequire(import.meta.url)('../../../electron/workbench/workspaceStorage.cjs')
  const db = new DatabaseSync(':memory:')
  onTestFinished(() => db.close())
  const store = workspaceStorage(db, fixture().safeStorage, scope, key)
  const turn = { prompt: '', answer: '\ud83c', status: 'running', error: 'old' }
  const tasks = Array.from({ length: 8 }, (_, i) => ({
    id: String(i), project: 'p', draft: 'z'.repeat(2097152), turns: i ? [] : [turn],
  }))
  const data = { active: '0', projects: [{ id: 'p', name: 'project' }], tasks }
  const patch = { count: 1, offset: 1, delta: '\udf31\n"茶', status: 'running', error: '提示' }
  const before = Buffer.byteLength(JSON.stringify(turn))
  const after = Buffer.byteLength(JSON.stringify({ ...turn, answer: '🌱\n"茶', error: patch.error }))
  const excess = Buffer.byteLength(JSON.stringify(data)) + after - before - 16 * 1024 * 1024
  tasks[7].draft = tasks[7].draft.slice(excess)
  store.write(data)
  expect(() => store.writeReply('0', { ...patch, delta: patch.delta + 'a' })).toThrow('BAD_REQUEST')
  store.writeReply('0', patch)
  expect(() => store.writeReply('0', { ...patch, offset: 5, delta: 'a' })).toThrow('BAD_REQUEST')
  expect(store.read().tasks[0].turns[0].answer).toBe('🌱\n"茶')
})

it('journals only deltas across reopen, rolls back compaction and bounds encrypted replay', () => {
  const { workspaceStorage } = createRequire(import.meta.url)('../../../electron/workbench/workspaceStorage.cjs')
  const { safeStorage } = fixture()
  const db = new DatabaseSync(':memory:')
  onTestFinished(() => db.close())
  const store = () => workspaceStorage(db, safeStorage, scope, key)
  const rows = () => db.prepare('SELECT ref, sealed FROM workspace_histories ORDER BY rowid').all()
  const data = { active: 'a', projects: [{ id: 'p', name: 'project' }], tasks: ['a','b'].map(id => ({
    id, project: 'p', draft: '', turns: [{ prompt: id, answer: 'x'.repeat(1024 * 1024), status: 'done', error: '' },
      { prompt: 'new', answer: '', status: 'running', error: '' }],
  })) }
  let session = store()
  session.write(data)
  const base = rows()
  const patch = { count: 2, offset: 0, delta: '🌱', status: 'running', error: '' }
  session.writeReply('a', patch)
  session.writeReply('b', patch)
  session.writeDraft('a', 'draft')
  expect(rows().slice(0, 2)).toEqual(base)
  expect(rows()).toHaveLength(4)
  for (const row of rows().slice(2)) expect(safeStorage.decryptString(Buffer.from(row.sealed as Uint8Array)).length).toBeLessThan(512)
  session = store()
  const loaded = session.read()
  expect(loaded.tasks[0].draft).toBe('draft')
  expect(loaded.tasks[0].turns[1].answer).toBe('🌱')
  loaded.tasks[1].title = 'renamed'
  session.write(loaded)
  expect(rows()).toHaveLength(4)
  for (let i = 1; i < 32; i++) session.writeReply('a', { ...patch, offset: i * 2 })
  const pending = rows()
  expect(pending).toHaveLength(35)
  db.exec(`CREATE TRIGGER fail BEFORE DELETE ON workspace_histories BEGIN SELECT RAISE(ABORT,'full'); END`)
  expect(() => session.writeReply('a', { ...patch, offset: 64 })).toThrow('full')
  expect(rows()).toEqual(pending)
  expect(store().read().tasks[0].turns[1].answer).toBe('🌱'.repeat(32))
  db.exec('DROP TRIGGER fail')
  session.writeReply('a', { ...patch, offset: 64 })
  expect(rows()).toHaveLength(3)
  session.writeReply('a', { ...patch, offset: 66, delta: '', status: 'done' })
  const restored = store().read()
  expect(restored.tasks[0].turns[1]).toMatchObject({ status: 'done', answer: '🌱'.repeat(33) })
  expect(restored.tasks[1].turns[1].answer).toBe('🌱')
  db.prepare('DELETE FROM workspace_histories WHERE ref=?').run(pending[3].ref)
  expect(() => store().read()).toThrow('CREDENTIAL_UNAVAILABLE')
})

it('only reads project assets for the saved active task and live workspace session', async () => {
  const { createConnection } = createRequire(import.meta.url)('../../../electron/workbench/connection.cjs')
  const { open } = fixture()
  const list = vi.fn(() => ({ items: [], more: false }))
  const bindAsset = vi.fn()
  const removeAsset = vi.fn()
  const connection = createConnection({ vault: open(), revoke() {}, projectAssets: list, bindAsset, removeAsset,
    request: async () => Response.json({ data: [{ id: 'gpt-6-astra' }] }),
  })
  await connection.connect(key)
  const { session } = connection.openWorkspace()
  const data = { active: 't', projects: [{ id: 'p', name: 'project' }],
    tasks: [{ id: 't', project: 'p', draft: '', turns: [] }] }
  expect(() => connection.listProjectAssets(session, 't', 0)).toThrow('STALE_PROFILE')
  connection.saveWorkspace(session, data)
  expect(() => connection.listProjectAssets(session, 'wrong', 0)).toThrow('STALE_PROFILE')
  expect(connection.listProjectAssets(session, 't', 2)).toEqual({ items: [], more: false })
  const verify = vi.fn()
  expect(() => connection.bindProjectAsset(session, 't', 'other', 'image:a', verify)).toThrow('STALE_PROFILE')
  expect(() => connection.removeProjectAsset(session, 'wrong', 'p', 'image:a')).toThrow('STALE_PROFILE')
  const digest = createHash('sha256').update('image').digest('hex')
  const scope = connection.generationScope()
  connection.rememberGenerated(scope, 'images', Buffer.from('image'))
  expect(connection.consumeGenerated(session,'t','other','images',digest)).toBe(false)
  expect(connection.consumeGenerated(session,'t','p','media',digest)).toBe(false)
  expect(connection.consumeGenerated(session,'t','p','images',digest)).toBe(true)
  expect(connection.consumeGenerated(session,'t','p','images',digest)).toBe(false)
  connection.bindProjectAsset(session, 't', 'p', 'image:a', verify)
  connection.removeProjectAsset(session, 't', 'p', 'image:a')
  connection.openWorkspace()
  expect(() => connection.bindProjectAsset(session, 't', 'p', 'image:a', verify)).toThrow('STALE_PROFILE')
  expect(() => connection.removeProjectAsset(session, 't', 'p', 'image:a')).toThrow('STALE_PROFILE')
  expect(bindAsset.mock.calls).toEqual([['image:a', verify]])
  expect(removeAsset.mock.calls).toEqual([['image:a']])
  expect(() => connection.listProjectAssets(session, 't', 0)).toThrow('STALE_PROFILE')
  expect(list.mock.calls).toEqual([[2]])
  connection.close()
})

it('keeps text documents encrypted across restarts, isolated by account and active project', async () => {
  const { createConnection } = createRequire(import.meta.url)('../../../electron/workbench/connection.cjs')
  const { open, filename } = fixture()
  const start = () => createConnection({ vault: open(), revoke() {}, request: async () => Response.json({data:[{id:'gpt-6-astra'}]}) })
  const data = {active:'t', projects:[{id:'p',name:'project'},{id:'q',name:'other'}],
    tasks:[{id:'t',project:'p',draft:'',turns:[]},{id:'u',project:'q',draft:'',turns:[]}]}
  const a = start()
  await a.connect(key)
  const {session} = a.openWorkspace()
  a.saveWorkspace(session,data)
  const draft = (text?:string) => a.creationDraft(session,'t','p','image',text)
  draft('private draft content')
  expect(readFileSync(filename).includes('private draft content')).toBe(false)
  expect(() => draft(key)).toThrow('BAD_REQUEST')
  expect(() => draft('sk-secret123456')).toThrow('BAD_REQUEST')
  expect(a.creationDraft(session,'t','p','video')).toBeNull()
  a.creationDraft(session,'t','p','canvas','canvas private title')
  expect(a.creationDraft(session,'t','p','canvas')).toBe('canvas private title')
  expect(readFileSync(filename).includes('canvas private title')).toBe(false)
  expect(draft()).toBe('private draft content')
  const act = (action:unknown) => a.projectDocuments(session,'t','p',action)
  const add = {kind:'add',name:'notes.md',text:'private document content'}
  for (const patch of [{name:'../a.txt'},{name:'a.html'},{text:key},{text:'x'.repeat(131073)},{text:'\0'}]) {
    expect(() => act({...add,...patch})).toThrow('BAD_REQUEST')
  }
  const ref = act(add)
  expect(act({kind:'list'})).toEqual([expect.objectContaining({ref,name:add.name,length:add.text.length})])
  expect(readFileSync(filename).includes(add.text)).toBe(false)
  const skill = (action:unknown) => a.projectSkill(session,'t','p',action)
  const {token} = skill({kind:'grant',refs:[ref]})
  expect(skill({kind:'run',token})).toEqual([{name:add.name,text:add.text}])
  a.saveWorkspace(session,{...data,active:'u'})
  expect(() => act({kind:'read',ref})).toThrow('STALE_PROFILE')
  expect(() => skill({kind:'run',token})).toThrow('STALE_PROFILE')
  expect(() => a.projectSkill(session,'u','q',{kind:'grant',refs:[ref]})).toThrow()
  a.saveWorkspace(session,data)
  expect(skill({kind:'status'})).toBeNull()
  expect(() => skill({kind:'run',token})).toThrow()
  a.saveWorkspace(session,{...data,active:'u'})
  expect(() => draft()).toThrow('STALE_PROFILE')
  expect(a.projectDocuments(session,'u','q',{kind:'remove',ref})).toBe(false)
  await a.connect('other-for-tests-1234')
  const next = a.openWorkspace().session
  a.saveWorkspace(next,data)
  expect(a.creationDraft(next,'t','p','image')).toBeNull()
  expect(a.projectDocuments(next,'t','p',{kind:'list'})).toEqual([])
  a.close()
  const b = start()
  await b.connect(key)
  const reopened = b.openWorkspace().session
  b.saveWorkspace(reopened,data)
  expect(b.creationDraft(reopened,'t','p','image')).toBe('private draft content')
  expect(b.projectDocuments(reopened,'t','p',{kind:'read',ref}).text).toBe(add.text)
  b.projectSkill(reopened,'t','p',{kind:'grant',refs:[ref]})
  expect(b.projectDocuments(reopened,'t','p',{kind:'remove',ref})).toBe(true)
  expect(b.projectSkill(reopened,'t','p',{kind:'status'})).toBeNull()
  expect(b.projectDocuments(reopened,'t','p',{kind:'list'})).toEqual([])
})

it('validates native video payloads before dispatch and consumes an authenticated result URL once without credentials', async () => {
  const address = 'https://cdn.example.test/result.mp4?signature=temporary'
  const requests: [string,RequestInit][] = []
  const c = createConnection({vault:fixture().open(),revoke(){},request:async (url:string, init:RequestInit) => {
    if (url.endsWith('/models')) return Response.json({data:[{id:'sd2-933-3'}]})
    requests.push([url, init])
    if (init.method === 'POST') return Response.json({data:{task_id:'sd-job',status:'processing'}})
    if (url.endsWith('/videos/sd-job')) return Response.json({data:{task_id:'sd-job',status:'SUCCEEDED',object:address}})
    return new Response(new Uint8Array([0x1a,0x45,0xdf,0xa3,1,2,3,4]))
  }})
  await c.connect(key)
  const { accountId } = await c.h3Account()
  const payload = {model:'sd2-933-3',prompt:'river',seconds:'8',resolution:'720p',aspect_ratio:'16:9'}
  const choice = {localId:'sd-local',profileId:'workbench',accountId,payload}
  for (const patch of [{model:'wan3.0-video-720p'}, {model:'sd2.0-15s'}, {seconds:'16'}, {aspect_ratio:'21:9'},
    {url:address}, {media:[{type:'first_frame',url:address}]}, {media:[{type:'last_frame',url:'https://a.uguu.se/f.png'}]}]) {
    await expect(c.submitH3({...choice,payload:{...payload,...patch}})).rejects.toThrow('BAD_REQUEST')
  }
  expect(requests).toHaveLength(0)
  const result = await c.submitH3({...choice,payload:{...payload,media:[{type:'first_frame',url:'https://a.uguu.se/f.png'}]}})
  expect(result).toMatchObject({remoteTaskId:'sd-job',status:'running'})
  const ids = {localId:choice.localId,profileId:choice.profileId,remoteId:'sd-job',sealedH3:result.sealedH3}
  expect(await c.resumeH3(ids)).toEqual({status:'succeeded',progress:0})
  await c.downloadH3(ids)
  await c.downloadH3(ids)
  expect(requests.map(([url]) => url)).toEqual(['https://vip.aittco.com/v1/videos','https://vip.aittco.com/v1/videos/sd-job',address,'https://vip.aittco.com/v1/videos/sd-job/content'])
  expect(requests[2][1]).toMatchObject({redirect:'manual',credentials:'omit'})
  expect(requests[2][1].headers).toBeUndefined()
  expect(JSON.stringify(result)).not.toContain(key)
})

it('blocks updates during office work and MCP, releases after cancellation and rejects stale sessions', async () => {
  const local = createRequire(import.meta.url)
  const { createConnection } = local('../../../electron/workbench/connection.cjs')
  const { createUpdateController } = local('../../../electron/desktop-updater.cjs')
  const { open } = fixture()
  const conn = createConnection({ vault: open(), revoke() {}, request: async () => Response.json({data:[{id:'gpt-6-astra'}]}) })
  const updater = Object.assign(new EventEmitter(), { quitAndInstall: vi.fn() })
  const updates = createUpdateController({updater,currentVersion:'0.4.6-banana.27',enabled:true,hasLocalRun:conn.hasActiveTasks})
  updater.emit('update-downloaded',{version:'0.4.6-banana.28'})
  updates.setBusy(false)
  const host = local('../../../electron/workbench/documents/host.cjs')
  const convert = vi.spyOn(host,'convert').mockImplementation((_action,_docs,signal) =>
    new Promise(resolve=>(signal as AbortSignal).addEventListener('abort',()=>resolve({text:'stale'}))))
  try {
    await conn.connect(key)
    const {session} = conn.openWorkspace()
    conn.saveWorkspace(session,{active:'t', projects:[{id:'p',name:'project'}],
      tasks:[{id:'t',project:'p',draft:'',turns:[]}]})
    const skill = (action:unknown) => conn.projectSkill(session,'t','p',action)
    const ref = conn.projectDocuments(session,'t','p',{kind:'add',name:'x.txt',text:'云岫'})
    const {token} = skill({kind:'grant',refs:[ref]})
    const connecting = skill({kind:'mcpConnect',token})
    expect((await updates.install()).ok).toBe(false)
    const {id} = await connecting
    const counting = skill({kind:'mcpRun',token,id})
    expect((await updates.install()).ok).toBe(false)
    expect(await counting).toEqual([{lines:1,characters:2}])
    expect(conn.hasActiveTasks()).toBe(false)
    const converting = conn.officeDocument(session,'t','p',{kind:'export',token,format:'pdf'})
    expect((await updates.install()).ok).toBe(false)
    expect(updater.quitAndInstall).not.toHaveBeenCalled()
    skill({kind:'revoke',token})
    await expect(converting).rejects.toThrow('STALE_PROFILE')
    expect(()=>skill({kind:'mcpRun',token,id})).toThrow('STALE_PROFILE')
    expect((await updates.install()).ok).toBe(true)
    expect(updater.quitAndInstall).toHaveBeenCalledOnce()
  } finally {
    convert.mockRestore()
    updates.dispose()
    conn.close()
  }
})
