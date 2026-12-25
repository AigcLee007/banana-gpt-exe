import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import binaries from '../../electron/workbench/coreBinary.cjs'
import resources from '../../build/workbench-binaries.cjs'

test('pins a different binary and npm archive for each desktop target', () => {
  const manifests = ['win32-x64', 'darwin-arm64', 'darwin-x64'].map(target => {
    const pin = binaries.pin(target)
    assert.match(pin.sha256, /^[a-f0-9]{64}$/)
    assert.match(pin.sha512, /^[a-zA-Z0-9+/]{86}==$/)
    assert.ok(pin.archive.endsWith(`-${target}.tgz`))
    assert.equal(new URL(pin.archive).origin, 'https://registry.npmjs.org')
    assert.ok(pin.path.endsWith('/' + pin.name))
    return pin
  })
  assert.equal(new Set(manifests.map(x => x.sha256)).size, 3)
  assert.throws(() => binaries.pin('win32-ia32'), /CODEX_UNAVAILABLE/)
  assert.throws(() => binaries.pin('__proto__'), /CODEX_UNAVAILABLE/)
  assert.equal(resources.forTarget(undefined), undefined)
  assert.throws(() => resources.forTarget('darwin-arm64', join(tmpdir(), 'missing-core-test')), /CODEX_UNAVAILABLE/)
})

test('never accepts an unverified executable or resolves a global Codex', async () => {
  const home = mkdtempSync(join(tmpdir(), 'binary-check-'))
  const path = join(home, binaries.pin('win32-x64').name)
  try {
    await assert.rejects(binaries.resolveCore(home, 'win32-x64'), /CODEX_UNAVAILABLE/)
    writeFileSync(path, 'untrusted')
    await assert.rejects(binaries.resolveCore(home, 'win32-x64'), /CODEX_UNAVAILABLE/)
    await assert.rejects(binaries.resolveCore('.', 'win32-x64'), /CODEX_UNAVAILABLE/)
  } finally {
    unlinkSync(path)
    rmdirSync(home)
  }
})
