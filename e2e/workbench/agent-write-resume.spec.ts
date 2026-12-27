import { test, expect } from '@playwright/test'
import { mkdirSync, readFileSync, statSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { launchOffline } from './offline'
import type {} from '../../src/workbench/runtime/contracts'

test('an interrupted edit survives a cold restart without writing the file twice', async ({}, info) => {
  test.setTimeout(180000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const root = info.outputPath('续接工程')
  mkdirSync(root, { recursive: true })
  const file = join(root, 'created.js')
  let modified = 0n
  for (const restart of [false, true]) {
    const app = await launchOffline({
      executablePath, args: ['--user-data-dir=' + info.outputPath('profile'), ...(executablePath ? [] : ['.'])],
      env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1', AITTCO_WORKBENCH_AGENT_PREVIEW: '1' },
    })
    try {
      await app.evaluate(({ dialog }, { root, restart }) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] })
        let warned = false
        Reflect.set(dialog, 'showMessageBox', async (...params: { title?: string }[]) => {
          if (params.at(-1)?.title === '核对上次请求费用' && !warned) {
            warned = true
            return { response: 0, checkboxChecked: false }
          }
          return { response: 1, checkboxChecked: false }
        })
        const posts: boolean[] = []
        Reflect.set(globalThis, 'budgetPosts', posts)
        globalThis.fetch = async (url, init) => {
          const model = 'gpt-6.3-astra'
          const path = new URL(String(url)).pathname
          if (path === '/v1/models') return Response.json({ data: [{ id: model }] })
          const body = JSON.parse(String(init?.body))
          const trace = JSON.stringify(body.input)
          posts.push(path === '/v1/responses' && (!restart || trace.includes('verified')))
          if (!restart && posts.length === 2) throw Error('simulated network outage')
          if (posts.length > 2) throw Error('unexpected retry')
          const output = posts.length === 2
            ? [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '已核对写入记录。' }] }]
            : [{ type: 'function_call', call_id: restart ? 'call_again' : 'call_first', name: 'edit_file',
              arguments: JSON.stringify({ path: 'created.js', version: 'new', find: '', replace: 'module.exports = 42' }) }]
          const frame = { type: 'response.completed', response: { id: 'resp_' + posts.length, model, status: 'completed',
            output, usage: { input_tokens: 100, output_tokens: 10 } } }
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
      await expect(button('续接工程 项目只读')).toBeVisible({ timeout: 20000 })
      await expect(page.locator('[data-wb="model"]')).toContainText('GPT-6.3 Astra', { timeout: 30000 })
      const access = page.locator('[data-wb="mode"]')
      await expect(access).toHaveText('只读分析')
      expect(await posts()).toEqual([])
      await access.click()
      await page.locator('[data-policy="full"]').click()
      await expect(access).toHaveText('完全访问')
      expect(await posts()).toEqual([])
      if (restart) {
        await expect(page.getByText(/本地阶段记录/).first()).toBeVisible()
        await button('继续本轮').click()
        await expect(page.getByText(/已保留进度，未发起新请求/).first()).toBeVisible()
        expect(await posts()).toEqual([])
        await button('继续本轮').click()
        await expect(page.getByText('已核对写入记录。', { exact: true }).first()).toBeVisible({ timeout: 35000 })
        await expect(page.getByText(/已跳过 1 次重复修改/)).toBeVisible()
        expect(statSync(file, { bigint: true }).mtimeNs).toBe(modified)
        await page.screenshot({ path: info.outputPath('resume.png'), scale: 'css' })
      } else {
        const editor = page.getByRole('textbox', { name: '任务输入' })
        await editor.fill('创建一个导出 42 的模块')
        await editor.press('Enter')
        await expect(button('继续本轮')).toBeVisible({ timeout: 35000 })
        await expect(page.getByText(/已保存进度，未自动重发/)).toBeVisible()
        await expect(page.getByText(/本地阶段记录/).first()).toBeVisible()
        await expect(page.getByText(/写入记录 · created\.js/).first()).toBeVisible()
        modified = statSync(file, { bigint: true }).mtimeNs
      }
      await expect(page.getByText(/写入 1 次 · 命令正常退出 0 项/).first()).toBeVisible()
      expect(readFileSync(file, 'utf8')).toBe('module.exports = 42')
      expect(await posts()).toEqual([true, true])
    } finally {
      await app.close()
    }
  }
})
