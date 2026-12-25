import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import binaries from '../../electron/workbench/coreBinary.cjs'
import resources from '../../build/workbench-binaries.cjs'

test('agent preview is explicit in source and cannot be turned on through the release environment', async () => {
  const { desktopMode, previewMetadata } = (await import('../../electron/workbench/desktopMode.cjs')).default
  const flags = { AITTCO_WORKBENCH: '1', AITTCO_WORKBENCH_AGENT_PREVIEW: '1' }
  assert.equal(desktopMode(false, {}, flags).preview, true)
  assert.equal(desktopMode(false, {}, { AITTCO_WORKBENCH_AGENT_PREVIEW: '1' }).preview, false)
  assert.equal(desktopMode(false, {}, { ...flags, VITE_DEV_SERVER_URL: 'http://localhost' }).preview, false)
  assert.equal(desktopMode(true, {}, flags).preview, false)
  assert.equal(desktopMode(true, { workbenchAgentPreview: true }, flags).preview, false)
  assert.equal(desktopMode(true, {}, {}).workbench, false)
  assert.deepEqual(desktopMode(true, previewMetadata, { VITE_DEV_SERVER_URL: 'http://localhost' }),
    { preview: true, workbench: true, isDev: false, allowUpdates: false })
  assert.equal(desktopMode(true, {}, {}).allowUpdates, true)
})

test('preview packaging refuses installers, publication and absent cores', async () => {
  const { checkPreview } = (await import('../../build/workbench-preview-guard.cjs')).default
  const args = ['--win', '--x64', '--dir', '--publish', 'never']
  const env = { AITTCO_CORE_TARGET: 'win32-x64' }
  assert.doesNotThrow(() => checkPreview(args, env))
  for (const invalid of [args.slice(0, -1), args.filter(x => x !== '--dir'), [...args, 'nsis'],
    [...args, '--publish', 'always'], [...args, '--mac']]) {
    assert.throws(() => checkPreview(invalid, env))
  }
  assert.throws(() => checkPreview(args, {}))
  assert.throws(() => checkPreview(args, { ...env, DESKTOP_RELEASE: 'true' }))
})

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
