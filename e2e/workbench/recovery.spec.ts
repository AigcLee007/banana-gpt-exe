import { spawn } from 'node:child_process'
import { mkdtemp } from 'node:fs/promises'
import { resolve } from 'node:path'
import { launchOffline } from './offline'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import type {} from '../../src/workbench/runtime/contracts'

async function isolatedDesktop(info: TestInfo) {
  const path = await mkdtemp(info.outputPath('profile-'))
  const profile = '--user-data-dir=' + path
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const args = executablePath ? [profile] : [profile, '.']
  const env = { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' }
  async function launch() {
    const desktop = await launchOffline({ executablePath, args, env })
    try {
      const page = await desktop.firstWindow()
      const userData = await desktop.evaluate(({ app, dialog }) => {
        dialog.showMessageBoxSync = () => 1
        return app.getPath('userData')
      })
      expect(resolve(userData)).toBe(resolve(path))
      await page.getByRole('tab', { name: '终端' }).click()
      return { desktop, page }
    } catch (error) {
      await desktop.close()
      throw error
    }
  }
  return { launch, args, env }
}

async function start(page: Page) {
  await page.getByRole('button', { name: '运行本地自检' }).click()
  await expect(page.getByRole('button', { name: '停止自检' })).toBeVisible()
  return page.evaluate(() => {
    const key = Object.keys(localStorage).find(k => k.startsWith('workbench:local:virtual:diagnostics:'))
    if (!key || !localStorage.getItem(key)) throw new Error('Missing diagnostic run ID')
    return localStorage.getItem(key)!
  })
}

function replay(page: Page, id: string) {
  return page.evaluate(runId => window.workbench!.replay(runId, 0), id)
}

for (const example of [false, true]) test(`an abrupt main process exit is reconciled exactly once across two restarts, example=${example}`, async ({}, info) => {
  test.setTimeout(90000)
  const { launch } = await isolatedDesktop(info)
  const { desktop, page } = await launch()
  let killed = false
  let id: string
  try {
    if (example) {
      const panel = page.getByRole('region', { name: '工具回放' })
      await panel.getByText('开始回放').click()
      await expect(panel.getByText('继续模拟')).toBeVisible()
      id = await page.evaluate(() => {
        const key = Object.keys(localStorage).find(k => k.startsWith('workbench:example:'))
        if (!key || !localStorage.getItem(key)) throw Error('Missing example ID')
        return localStorage.getItem(key)!
      })
      expect((await replay(page, id)).at(-1)?.kind).toBe('run.paused')
    } else id = await start(page)
    expect((await replay(page, id))[0].kind).toBe('run.started')
    const closed = desktop.waitForEvent('close')
    // On Windows desktop.process() is Playwright’s cmd.exe wrapper.
    const pid = await desktop.evaluate(() => process.pid)
    killed = process.kill(pid, 'SIGKILL')
    await closed
  } finally {
    if (!killed) await desktop.close()
  }

  let previous
  for (let i = 0; i < 2; i++) {
    const reopened = await launch()
    try {
      const events = await replay(reopened.page, id)
      expect(events.filter(e => e.kind.startsWith('run.')).map(e => e.kind)).toEqual(
        example ? ['run.started', 'run.paused', 'run.failed'] : ['run.started', 'run.failed'])
      if (example) {
        expect(events.filter(e => e.kind === 'tool.started')).toHaveLength(1)
        const panel = reopened.page.getByRole('region', { name: '工具回放' })
        await expect(panel.getByRole('status')).toContainText('已中断')
        await expect(panel.getByText('继续模拟')).toHaveCount(0)
      }
      expect(events.at(-1)).toMatchObject({ runId: id, seq: events.length, payload: { code: 'interrupted' } })
      if (previous) expect(events).toEqual(previous)
      previous = events
    } finally {
      await reopened.desktop.close()
    }
  }
})

test('second launch exits and leaves the original diagnostic running', async ({}, info) => {
  const { launch, args, env } = await isolatedDesktop(info)
  const { desktop, page } = await launch()
  try {
    const exe = await desktop.evaluate(() => process.execPath)
    const notified = desktop.evaluate(({ app }) => new Promise<void>(done => app.once('second-instance', () => done())))
    const id = await start(page)
    const second = spawn(exe, args, { env, stdio: 'ignore' })
    try {
      await expect.poll(() => second.exitCode).toBe(0)
      await notified
      await expect(page.getByText('自检完成', { exact: true }).first()).toBeVisible()
      expect((await replay(page, id)).map(e => e.kind)).toEqual(['run.started', 'text.delta', 'run.completed'])
    } finally {
      if (second.exitCode === null && second.signalCode === null) second.kill()
    }
  } finally {
    await desktop.close()
  }
})
