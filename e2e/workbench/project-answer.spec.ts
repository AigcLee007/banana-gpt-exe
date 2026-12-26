import { test, expect } from '@playwright/test'
import { mkdirSync, writeFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { launchOffline } from './offline'
import type {} from '../../src/workbench/runtime/contracts'

test('read-only GPT answers the project progress question without spending every request on discovery', async ({}, info) => {
  test.setTimeout(120000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const root = info.outputPath('工程')
  mkdirSync(join(root, 'docs'), { recursive: true })
  writeFileSync(join(root, 'docs', 'workbench-progress.md'), 'P07 切窗测试通过，尚未验证 macOS。')
  const app = await launchOffline({
    executablePath, args: ['--user-data-dir=' + info.outputPath('profile'), ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1', AITTCO_WORKBENCH_AGENT_PREVIEW: '1' },
  })
  try {
    await app.evaluate(({ dialog }, directory) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] })
      const posts: boolean[] = []
      Reflect.set(globalThis, 'progressPosts', posts)
      globalThis.fetch = async (url, init) => {
        const path = new URL(String(url)).pathname
        const model = 'gpt-6.3-astra'
        if (path === '/v1/models') return Response.json({ data: [{ id: model }] })
        const body = JSON.parse(String(init?.body))
        const input = JSON.stringify(body.input)
        posts.push(path === '/v1/responses' && body.model === model && body.reasoning?.effort === 'high' && body.store === false && !body.tools &&
          input.includes('帮我看看工作台开发进度') && input.includes('P07 切窗测试通过') && !input.includes(directory))
        const text = '切窗测试通过，macOS 验证待完成。'
        const frame = { type: 'response.completed', response: {
          id: 'resp_1', status: 'completed', model, usage: { input_tokens: 65530, output_tokens: 25 },
          output: [{ type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text }] }],
        } }
        return new Response('data: ' + JSON.stringify(frame) + '\n\n', { headers: { 'content-type': 'text/event-stream' } })
      }
    }, realpathSync.native(root))
    const page = await app.firstWindow()
    page.setDefaultTimeout(30000)
    const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
    await expect(page.locator('[data-wb="frame"]')).toBeVisible()
    await page.evaluate(() => window.workbench!.connect('offline-test-1234'))
    await page.reload()
    await button('选择项目文件夹').click()
    await expect(button('工程 项目只读')).toBeVisible({ timeout: 20000 })
    const model = page.locator('[data-wb="model"]')
    await expect(model).toContainText('GPT-6.3 Astra')
    const composer = page.locator('[data-wb="compose"]')
    const size = await composer.evaluate(el => [el.clientHeight, window.innerHeight])
    console.log('Composer / viewport', size)
    expect(size[0]).toBeLessThanOrEqual(150)
    await page.screenshot({ path: info.outputPath('compact.png'), scale: 'css' })
    await button('此计算机').click()
    await expect(page.getByText('切换项目', { exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    const access = page.locator('[data-wb="mode"]')
    await access.click()
    await page.screenshot({ path: info.outputPath('permissions.png'), scale: 'css' })
    await page.getByRole('button', { name: /^请求批准/ }).click()
    await expect(access).toHaveText('请求批准')
    await access.click()
    await page.locator('.ats-choices').getByRole('button', { name: '只读分析' }).click()
    await expect(access).toHaveText('只读分析')
    await model.click()
    await page.getByRole('radio', { name: '高' }).click()
    await expect(model).toContainText('高')
    const editor = page.getByRole('textbox', { name: '任务输入' })
    await editor.fill('帮我看看工作台开发进度')
    await editor.press('Enter')
    const answer = page.getByText('切窗测试通过，macOS 验证待完成。', { exact: true }).first()
    await expect(answer).toBeVisible({ timeout: 40000 }).catch(async error => {
      console.log(await page.locator('[data-wb="frame"]').innerText())
      console.log(await app.evaluate(() => Reflect.get(globalThis, 'progressPosts')))
      throw error
    })
    await expect(page.getByText(/已达上限|已到上限/)).toHaveCount(0)
    await expect(button('继续本轮')).toHaveCount(0)
    await page.reload()
    await expect(answer).toBeVisible({ timeout: 15000 })
    await expect(model).toContainText('高')
    expect(await app.evaluate(() => Reflect.get(globalThis, 'progressPosts'))).toEqual([true])
  } finally {
    await app.close()
  }
})
