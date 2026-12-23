import { _electron, expect, test } from '@playwright/test'
import type {} from '../../src/workbench/runtime/contracts'

test('local self-check, stop, replay and restart in an isolated desktop profile', async ({}, info) => {
  test.setTimeout(90000)
  const profile = '--user-data-dir=' + info.outputPath('runtime-profile')
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const launch = () =>
    _electron.launch({
      executablePath,
      args: executablePath ? [profile] : [profile, '.'],
      env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
    })
  const app = await launch()
  try {
    const page = await app.firstWindow()
    // Exercise the real close handler, without leaving a native prompt open in CI.
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBoxSync = () => 1
    })
    const tab = page.getByRole('tab', { name: '终端' })
    await tab.click()
    const start = page.getByRole('button', { name: '运行本地自检' })
    await start.click()
    await page.getByRole('button', { name: '停止自检' }).click()
    await expect(page.getByText('已停止', { exact: true }).first()).toBeVisible()
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBoxSync = () => 0
    })
    await start.click()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
    await expect
      .poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isMinimized()))
      .toBe(true)
    await app.evaluate(({ BrowserWindow, dialog }) => {
      dialog.showMessageBoxSync = () => 1
      BrowserWindow.getAllWindows()[0].restore()
    })
    await expect(page.getByText('自检完成', { exact: true }).first()).toBeVisible()
    await page.reload()
    await tab.click()
    await expect(page.getByText('自检完成', { exact: true }).first()).toBeVisible()
    expect(
      await page.evaluate(async () => {
        const iframe = document.createElement('iframe')
        const loaded = new Promise((resolve) => {
          iframe.onload = resolve
        })
        iframe.src = 'about:blank'
        document.body.append(iframe)
        await loaded
        const exposed = Boolean(iframe.contentWindow?.workbench)
        iframe.remove()
        return exposed
      }),
    ).toBe(false)
    await expect(page.evaluate(() => window.workbench!.replay('../unauthorized', -1))).rejects.toThrow()
    await expect(page.evaluate(() => window.workbench!.chooseProject('invalid', 'task'))).rejects.toThrow()
    await page.screenshot({ path: info.outputPath('self-check.png') })
  } finally {
    await app.close()
  }
  const reopened = await launch()
  try {
    const page = await reopened.firstWindow()
    await page.getByRole('tab', { name: '终端' }).click()
    await expect(page.getByText('自检完成', { exact: true }).first()).toBeVisible()
    await reopened.evaluate(({ dialog }) => {
      dialog.showMessageBoxSync = () => 1
    })
    await page.getByRole('button', { name: '运行本地自检' }).click()
    await reopened.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
    await expect.poll(() => page.isClosed()).toBe(true)
  } finally {
    await reopened.close()
  }
})
