import { test, expect } from '@playwright/test'
import { mkdirSync, realpathSync } from 'node:fs'
import { launchOffline } from './offline'
import type {} from '../../src/workbench/runtime/contracts'

test('GPT permissions fit the composer and changing the model drops edit access', async ({}, info) => {
  test.setTimeout(150000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const root = info.outputPath('授权工程')
  mkdirSync(root, { recursive: true })
  const app = await launchOffline({
    executablePath, args: ['--user-data-dir=' + info.outputPath('profile'), ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1', AITTCO_WORKBENCH_AGENT_PREVIEW: '1' },
  })
  try {
    await app.evaluate(({ dialog, BrowserWindow }, directory) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] })
      const win = BrowserWindow.getAllWindows()[0]
      win.unmaximize()
      win.setMinimumSize(760, 420)
      win.setContentSize(1280, 650)
      globalThis.fetch = async url => {
        if (new URL(String(url)).pathname !== '/v1/models') throw Error('unexpected request')
        return Response.json({ data: ['gpt-6-astra', 'gpt-6.1-sol', 'gpt-6.3-astra', 'claude-sonnet-5-6', 'gemini-4-neon'].map(id => ({ id })) })
      }
    }, realpathSync.native(root))
    const page = await app.firstWindow()
    page.setDefaultTimeout(20000)
    await expect(page.locator('[data-wb="frame"]')).toBeVisible()
    await page.evaluate(() => window.workbench!.connect('offline-test-1234'))
    await page.reload()
    const picker = page.locator('[data-wb="model"]')
    const access = page.locator('[data-wb="mode"]')
    const menu = page.locator('[data-wb="menu"]')
    const fit = async (scroll = false) => {
      await expect(menu).toBeVisible()
      const box = await menu.evaluate(el => ({
        horizontal: el.scrollWidth - el.clientWidth, vertical: el.scrollHeight - el.clientHeight,
        top: el.getBoundingClientRect().top, left: el.getBoundingClientRect().left,
        right: innerWidth - el.getBoundingClientRect().right, bottom: innerHeight - el.getBoundingClientRect().bottom,
      }))
      expect(box.horizontal).toBe(0)
      if (!scroll) expect(box.vertical).toBe(0)
      expect(Math.min(box.top, box.left, box.right, box.bottom)).toBeGreaterThanOrEqual(0)
    }
    await expect(picker).toContainText('GPT-6', { timeout: 30000 })
    await access.click()
    await expect(menu).toContainText('请先选择项目')
    await expect(menu.locator('[data-policy=edit]')).toBeDisabled()
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: '选择项目文件夹', exact: true }).click()
    await expect(access).toHaveText('只读分析')
    for (const label of ['GPT-6 Astra', 'GPT-6.1 Sol']) {
      await picker.click()
      const option = menu.getByRole('button', { name: label, exact: true })
      await expect(option).toContainText('支持工具')
      await fit()
      await menu.screenshot({ path: info.outputPath('models.png'), scale: 'css' })
      await option.click()
      await expect(picker).toContainText(label)
      await expect(access).toHaveText('只读分析')
      await access.click()
      for (const policy of ['edit', 'assist', 'full', 'host']) await expect(menu.locator('[data-policy="' + policy + '"]')).toBeEnabled()
      await fit()
      await menu.screenshot({ path: info.outputPath('permissions.png'), scale: 'css' })
      await menu.locator('[data-policy=edit]').click()
      await expect(access).toHaveText('请求批准')
    }
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1024, 440))
    await access.click()
    await fit(true)
    await menu.getByRole('button', { name: '智能体 · 不写入' }).click()
    await expect(access).toHaveText('智能体')
    await access.click()
    await expect.poll(() => menu.evaluate(el => el.scrollTop)).toBe(0)
    await menu.locator('[data-policy=edit]').click()
    await expect(access).toHaveText('请求批准')
  } finally { await app.close() }
})
