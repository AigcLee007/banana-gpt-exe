import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it, onTestFinished } from 'vitest'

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

it.each(['unavailable', 'basic_text', 'unknown', 'error'])('keeps %s storage in memory only', backend => {
  const { open, filename, safeStorage } = fixture()
  safeStorage.isEncryptionAvailable = () => backend !== 'unavailable'
  safeStorage.getSelectedStorageBackend = () => {
    if (backend === 'error') throw new Error('denied')
    return backend
  }
  const vault = open()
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
