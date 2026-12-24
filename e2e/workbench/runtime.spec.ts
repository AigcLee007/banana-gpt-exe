import { launchOffline } from './offline'
import { expect, test } from '@playwright/test'
import type {} from '../../src/workbench/runtime/contracts'

test('desktop example survives refresh and is interrupted once across restart without resubmission', async ({}, info) => {
  test.setTimeout(90000)
  const profile = '--user-data-dir=' + info.outputPath('example-profile')
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const launch = () => launchOffline({
    executablePath,
    args: executablePath ? [profile] : [profile, '.'],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
  })
  const app = await launch()
  let id = ''
  try {
    const page = await app.firstWindow()
    const tab = page.getByRole('tab', { name: '终端' })
    const panel = page.getByRole('region', { name: '工具回放' })
    await tab.click()
    await panel.getByText('开始回放').click()
    await expect(panel.getByText('继续模拟')).toBeVisible()
    id = await page.evaluate(() => localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('workbench:example:'))!)!)
    expect(id).toBeTruthy()
    await page.reload()
    await tab.click()
    await expect(panel.getByText('继续模拟')).toBeVisible()
    expect(await page.evaluate(id => window.workbench!.replay(id, 0), id)).toHaveLength(5)
  } finally {
    await app.close()
  }
  const reopened = await launch()
  try {
    const page = await reopened.firstWindow()
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await page.reload()
      await page.getByRole('tab', { name: '终端' }).click()
      const panel = page.getByRole('region', { name: '工具回放' })
      await expect(panel.getByRole('status')).toContainText('已中断')
      await expect(panel.getByText('继续模拟')).toHaveCount(0)
      const events = await page.evaluate(id => window.workbench!.replay(id, 0), id)
      expect(events.map(e => e.kind)).toEqual([
        'run.started', 'tool.started', 'tool.progress', 'tool.completed', 'run.paused', 'run.failed',
      ])
      expect(events.at(-1)?.payload.code).toBe('interrupted')
      if (attempt) await panel.screenshot({ path: info.outputPath('interrupted.png') })
    }
  } finally {
    await reopened.close()
  }
})

test('offline tool replay stops, pauses before the next call and restarts cleanly', async ({}, info) => {
  const profile = '--user-data-dir=' + info.outputPath('replay-profile')
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const app = await launchOffline({
    executablePath,
    args: executablePath ? [profile] : [profile, '.'],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
  })
  try {
    const page = await app.firstWindow()
    await page.getByRole('tab', { name: '终端' }).click()
    const panel = page.getByRole('region', { name: '工具回放' })
    const scenario = panel.getByRole('combobox')
    const start = panel.getByRole('button', { name: '开始回放' })
    await start.click()
    await expect(scenario).toBeDisabled()
    await panel.getByText('停止回放').click()
    await expect(panel.getByRole('status')).toHaveText('回放已停止')
    await panel.getByText('重新回放').click()
    await expect(panel.getByRole('status')).toContainText('缺少用量数据')
    await expect(panel.getByText('未启动')).toBeVisible()
    await panel.getByText('检查画布尺寸').click()
    await expect(panel.getByText(/1920 × 1080/)).toBeVisible()
    await panel.screenshot({ path: info.outputPath('tool-replay.png') })
    await panel.getByText('继续模拟').click()
    await expect(panel.getByRole('status')).toContainText('回放完成')
    await expect(panel.getByText(/1920 × 1080/)).toBeVisible()
    await scenario.selectOption('TOOL_BUDGET')
    await expect(panel.getByRole('listitem')).toHaveCount(0)
    await start.click()
    await expect(panel.getByRole('status')).toContainText('已用完')
    await expect(panel.getByText('未启动')).toBeVisible()
    await panel.getByText('停止回放').click()
    await expect(panel.getByText('继续模拟')).toHaveCount(0)
    await scenario.selectOption('failed')
    await start.click()
    await expect(panel.getByRole('status')).toContainText('回放失败')
    await panel.getByText('生成构图预览').click()
    await expect(panel.getByText(/缩放比例必须大于零/)).toBeVisible()
    await panel.screenshot({ path: info.outputPath('tool-failure.png') })
    await scenario.selectOption('completed')
    await start.click()
    await expect(panel.getByRole('status')).toContainText('回放完成')
    await expect(panel.getByText('已完成')).toHaveCount(2)
    await expect(page.getByRole('button', { name: '运行本地自检' })).toBeEnabled()
    await page.reload()
    await page.getByRole('tab', { name: '素材' }).click()
    const composition = page.getByRole('img', { name: /离线示例构图/ })
    await expect(composition).toBeVisible()
    await page.getByRole('tab', { name: '终端' }).click()
    await scenario.selectOption('failed')
    await page.getByRole('tab', { name: '素材' }).click()
    await expect(composition).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('local self-check, stop, replay and restart in an isolated desktop profile', async ({}, info) => {
  test.setTimeout(90000)
  const profile = '--user-data-dir=' + info.outputPath('runtime-profile')
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const launch = () =>
    launchOffline({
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
