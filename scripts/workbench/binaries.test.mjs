import { verifyMacCore } from './mac-core.mjs'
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

test('only a menu can reuse a successful check, and changing or removing the file invalidates it', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'menu-probe-'))
  const path = join(directory, 'codex.exe')
  let reads = 0
  try {
    const available = binaries.createAvailability(async () => {
      reads++
      if (reads === 2) throw Error('CODEX_UNAVAILABLE')
      return path
    })
    assert.equal(await available(directory, 'win32-x64'), false)
    writeFileSync(path, 'test only', { mode: 0o700 })
    assert.equal(await available(directory, 'win32-x64'), true)
    assert.equal(await available(directory, 'win32-x64'), true)
    assert.equal(reads, 1)
    await assert.rejects(binaries.resolveCore(directory, 'win32-x64'), /CODEX_UNAVAILABLE/)
    writeFileSync(path, 'replacement')
    assert.equal(await available(directory, 'win32-x64'), false)
    assert.equal(await available(directory, 'win32-x64'), true)
    assert.equal(reads, 3)
    unlinkSync(path)
    assert.equal(await available(directory, 'win32-x64'), false)
  } finally {
    try { unlinkSync(path) } catch (error) { if (error.code !== 'ENOENT') throw error }
    rmdirSync(directory)
  }
})

test('a binary replaced during menu verification is not cached as available', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'menu-replace-'))
  const path = join(directory, 'codex.exe')
  let reads = 0
  try {
    writeFileSync(path, 'first', { mode: 0o700 })
    const available = binaries.createAvailability(async () => {
      if (++reads === 1) writeFileSync(path, 'new contents')
      return path
    })
    assert.equal(await available(directory, 'win32-x64'), false)
    assert.equal(await available(directory, 'win32-x64'), true)
    assert.equal(reads, 2)
  } finally {
    unlinkSync(path)
    rmdirSync(directory)
  }
})

test('concurrent menu checks of the same core share a single verification', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'menu-concurrent-'))
  const path = join(directory, 'codex.exe')
  let reads = 0
  try {
    writeFileSync(path, 'test only', { mode: 0o700 })
    const available = binaries.createAvailability(async () => {
      reads++
      return path
    })
    assert.deepEqual(await Promise.all(Array.from({ length: 5 }, () => available(directory, 'win32-x64'))),
      [true, true, true, true, true])
    assert.equal(reads, 1)
  } finally {
    unlinkSync(path)
    rmdirSync(directory)
  }
})

test('macOS core must match the requested CPU and be an executable', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'mac-core-'))
  const file = join(directory, 'codex')
  try {
    const header = Buffer.alloc(32)
    header.writeUInt32LE(0xfeedfacf)
    for (const [target, other, cpu] of [
      ['darwin-x64', 'darwin-arm64', 0x01000007],
      ['darwin-arm64', 'darwin-x64', 0x0100000c],
    ]) {
      header.writeUInt32LE(cpu, 4)
      header.writeUInt32LE(2, 12)
      writeFileSync(file, header)
      await verifyMacCore(file, target)
      await assert.rejects(verifyMacCore(file, other), /Mach-O/)
      header.writeUInt32LE(6, 12)
      writeFileSync(file, header)
      await assert.rejects(verifyMacCore(file, target), /Mach-O/)
    }
    writeFileSync(file, header.subarray(0, 8))
    await assert.rejects(verifyMacCore(file, 'darwin-arm64'), /Mach-O/)
  } finally { unlinkSync(file); rmdirSync(directory) }
})

test('Windows packaging removes the unstable user directory probe in a private template copy', async () => {
  const { readFileSync } = await import('node:fs')
  const nsis = (await import('app-builder-lib/out/targets/nsis/nsisUtil.js')).default
  const { useStableInstaller } = (await import('../../build/nsis-template.cjs')).default
  const source = nsis.nsisTemplatesDir
  const original = readFileSync(join(source,'multiUser.nsh'),'utf8')
  const copy = useStableInstaller()
  assert.notEqual(source, copy)
  assert.equal(copy, useStableInstaller())
  assert.equal(copy, nsis.nsisTemplatesDir)
  assert.equal(readFileSync(join(source,'multiUser.nsh'),'utf8'),original)
  const fixed = readFileSync(join(copy,'multiUser.nsh'),'utf8')
  assert.doesNotMatch(fixed, /System::Store/)
  assert.doesNotMatch(fixed, /SHGetKnownFolderPath/)
  assert.ok(fixed.includes('StrCpy $0 "$LocalAppData\\Programs"'))
  assert.ok(fixed.includes('StrCpy $INSTDIR $perUserInstallationFolder'))
  assert.ok(fixed.includes('!insertmacro GetDParameter $R0'))
})
