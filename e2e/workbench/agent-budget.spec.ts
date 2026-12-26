import { test, expect } from '@playwright/test'
import { mkdirSync, writeFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { launchOffline } from './offline'
import type {} from '../../src/workbench/runtime/contracts'

test('agent holds a budget across cold restart, refreshes evidence and continues only after approval', async ({}, info) => {
  test.setTimeout(180000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const root = info.outputPath('预算工程')
  mkdirSync(root, { recursive: true })
  for (const restart of [false, true]) {
    writeFileSync(join(root, 'sample.md'), restart ? '已变更的核对依据' : '首次读取的依据')
    const app = await launchOffline({
      executablePath, args: ['--user-data-dir=' + info.outputPath('profile'), ...(executablePath ? [] : ['.'])],
      env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1', AITTCO_WORKBENCH_AGENT_PREVIEW: '1' },
    })
    try {
      await app.evaluate(({ dialog }, { root, restart }) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] })
        const posts: boolean[] = []
        Reflect.set(globalThis, 'budgetPosts', posts)
        globalThis.fetch = async (url, init) => {
          const model = 'gpt-6.3-astra'
          const path = new URL(String(url)).pathname
          if (path === '/v1/models') return Response.json({ data: [{ id: model }] })
          const body = JSON.parse(String(init?.body))
          posts.push(path === '/v1/responses' && body.max_output_tokens > 0 &&
            (!restart || JSON.stringify(body.input).includes('已变更的核对依据')))
          if (posts.length > 1) throw Error('unexpected request')
          const output = restart
            ? [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '已经接续并复核变更。' }] }]
            : [{ type: 'function_call', call_id: 'call_read', name: 'read_file',
              arguments: JSON.stringify({ path: 'sample.md', offset: 0 }) }]
          const frame = { type: 'response.completed', response: { id: 'resp_1', model, status: 'completed',
            output, usage: { input_tokens: restart ? 100 : 99900, output_tokens: 10 } } }
          return new Response('data: ' + JSON.stringify(frame) + '\n\n', { headers: { 'content-type': 'text/event-stream' } })
        }
      }, { root: realpathSync.native(root), restart })
      const page = await app.firstWindow()
      page.setDefaultTimeout(25000)
      const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
      const posts = () => app.evaluate(() => Reflect.get(globalThis, 'budgetPosts'))
      await expect(page.locator('[data-wb="frame"]')).toBeVisible()
      // The restored workspace now queries /models before the offline dispatcher is installed.
      if (restart) await page.reload()
      else {
        await page.evaluate(() => window.workbench!.connect('offline-test-1234'))
        await page.reload()
        await button('选择项目文件夹').click()
      }
      await expect(button('预算工程 项目只读')).toBeVisible({ timeout: 20000 })
      await expect(page.locator('[data-wb="model"]')).toContainText('GPT-6.3 Astra', { timeout: 30000 })
      await button('更多选项').click()
      await button(restart ? '本轮预算 ¥0.1' : '设置本轮预算').click()
      const sheet = page.getByRole('dialog', { name: '智能体费用预算' })
      await sheet.getByLabel(/本轮总预算/).fill(restart ? '1' : '0.1')
      if (!restart) {
        await sheet.getByLabel(/输入单价/).fill('1')
        await sheet.getByLabel(/输出单价/).fill('2')
      } else {
        await expect(sheet.getByLabel(/输入单价/)).toHaveValue('1')
      }
      await button('保存本轮预算').click()
      expect(await posts()).toEqual([])
      if (restart) {
        await button('继续本轮').click()
        await expect(page.getByText('已经接续并复核变更。', { exact: true }).first()).toBeVisible({ timeout: 35000 })
        await expect(page.getByText('预估已用 ¥0.10004 / ¥1')).toBeVisible()
      } else {
        const editor = page.getByRole('textbox', { name: '任务输入' })
        await editor.fill('请核对当前依据')
        await editor.press('Enter')
        await expect(page.getByText(/剩余预估预算不足/)).toBeVisible({ timeout: 35000 })
        await expect(button('继续本轮')).toBeVisible()
      }
      expect(await posts()).toEqual([true])
    } finally {
      await app.close()
    }
  }
})
