import { createRequire } from 'node:module'
import { EventEmitter } from 'node:events'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const { createRecovery, checkSpace } = require('../../electron/update-recovery.cjs')
const { createUpdateController } = require('../../electron/desktop-updater.cjs')
const mib = 1024 * 1024

it('counts shared volumes once and checks separate volumes independently', () => {
  const volume = (dev: string) => ({ dev, free: BigInt(1300 * mib) })
  expect(() => checkSpace('D', 'C', 'C', 100 * mib, volume)).not.toThrow()
  expect(() => checkSpace('C', 'C', 'C', 100 * mib, volume)).toThrow(/1352 MiB/)
  expect(() => checkSpace('C', 'C', null, 100 * mib, volume)).not.toThrow()
  expect(() => checkSpace('D', 'C', 'E', 100 * mib, (dir: string) =>
    dir === 'E' ? { dev: dir, free: 0n } : volume(dir))).toThrow(/下载所在/)
  expect(() => checkSpace('C', 'C', null, NaN, volume)).toThrow(/大小/)
  expect(() => checkSpace('C', 'C', null, 1, () => { throw Error('private') })).toThrow(/可用空间/)
})

it('blocks low space twice and resumes an interrupted install only after a fresh check and consent', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'update-recovery-'))
  try {
    let free = 0n
    const recovery = createRecovery(profile, profile, profile, () => ({ dev:1, free }))
    const installerPath = join(profile, 'setup.exe')
    writeFileSync(installerPath, 'abc')
    const info = { version:'2', downloadedFile:installerPath, files:[
      { url:'setup.exe', size:3, sha512:createHash('sha512').update('abc').digest('base64') },
    ] }
    const updater = Object.assign(new EventEmitter(), {
      installerPath, getOrCreateDownloadHelper:async () => ({ cacheDirForPendingUpdate:profile }),
      checkForUpdates:vi.fn(), downloadUpdate:vi.fn(), quitAndInstall:vi.fn(),
    })
    const start = (currentVersion: string) => createUpdateController({ updater, currentVersion, recovery })
    const first = start('1')
    updater.emit('update-available', info)
    expect((await first.download()).error).toContain('空间不足')
    expect(updater.downloadUpdate).not.toHaveBeenCalled()
    free = BigInt(2048 * mib)
    await first.download()
    expect(updater.downloadUpdate).toHaveBeenCalledOnce()
    updater.emit('update-downloaded', info)
    first.setBusy(false)
    free = 0n
    expect((await first.install()).message).toContain('空间不足')
    expect(updater.quitAndInstall).not.toHaveBeenCalled()
    expect(recovery.interrupted('1')).toBe(false)
    free = BigInt(2048 * mib)
    expect((await first.install()).ok).toBe(true)
    first.dispose()
    const restart = start('1')
    expect(restart.getState()).toMatchObject({ interrupted:true, errorStage:'check' })
    restart.setBusy(false)
    expect((await restart.install()).ok).toBe(false)
    expect(updater.quitAndInstall).toHaveBeenCalledOnce()
    await restart.check()
    expect(updater.checkForUpdates).toHaveBeenCalledOnce()
    updater.emit('update-downloaded', info)
    expect((await restart.install()).ok).toBe(true)
    restart.dispose()
    expect(start('2').getState().status).toBe('idle')
    expect(existsSync(join(profile, 'pending-install.json'))).toBe(false)
  } finally { rmSync(profile, { recursive:true, force:true }) }
})

it('resumes a flushed handoff exactly once without replaying an installer', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'handoff-'))
  const pending = join(profile, 'pending-install.json.tmp')
  vi.useFakeTimers()
  try {
    const recovery = createRecovery(profile, profile, profile)
    writeFileSync(pending, JSON.stringify({ from:'1', to:'2' }))
    const updater = Object.assign(new EventEmitter(), {
      checkForUpdates:vi.fn(), quitAndInstall:vi.fn(),
    })
    const start = () => createUpdateController({ updater, currentVersion:'1', recovery })
    const controller = start()
    expect(controller.getState().interrupted).toBe(true)
    controller.start()
    await vi.advanceTimersByTimeAsync(10000)
    expect(updater.checkForUpdates).toHaveBeenCalledOnce()
    expect(updater.quitAndInstall).not.toHaveBeenCalled()
    controller.dispose()
    const next = start()
    next.start()
    await next.check()
    await vi.advanceTimersByTimeAsync(10000)
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(2)
    updater.emit('update-not-available')
    expect(existsSync(pending)).toBe(false)
    next.dispose()
    writeFileSync(pending, '{')
    expect(recovery.interrupted('1')).toBe(false)
    expect(existsSync(pending)).toBe(false)
  } finally {
    vi.useRealTimers()
    rmSync(profile, { recursive:true, force:true })
  }
})
