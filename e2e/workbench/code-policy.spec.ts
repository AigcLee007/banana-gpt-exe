import { test, expect } from '@playwright/test'
import { existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { launchOffline } from './offline'
import type {} from '../../src/workbench/runtime/contracts'

test('project consent lasts across agent turns, switching back prompts and restart is read-only', async ({}, info) => {
  test.setTimeout(150000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const root = info.outputPath('授权工程')
  mkdirSync(root, { recursive: true })
  const app = await launchOffline({
    executablePath, args: ['--user-data-dir=' + info.outputPath('profile'), ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1', AITTCO_WORKBENCH_AGENT_PREVIEW: '1' },
  })
  try {
    await app.evaluate(({ dialog }, directory) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] })
      const grants: string[] = []
      Reflect.set(globalThis, 'grants', grants)
      Reflect.set(dialog, 'showMessageBox', async (_parent: unknown, opts: {title: string}) => {
        grants.push(opts.title)
        return { response: grants.length === 1 ? 0 : 1, checkboxChecked: false }
      })
      let n = 0
      const steps = [
        ['edit_file', { path: 'one.js', version: 'new', find: '', replace: 'console.log(1)' }],
        ['run_command', { program: 'node', args: ['one.js'] }],
        null,
        ['edit_file', { path: 'two.md', version: 'new', find: '', replace: 'second' }],
        null,
        ['edit_file', { path: 'three.md', version: 'new', find: '', replace: 'third' }],
        null,
      ]
      globalThis.fetch = async url => {
        const model = 'claude-sonnet-5-6'
        const path = new URL(String(url)).pathname
        if (path === '/v1/models') return Response.json({ data: [{ id: model }] })
        if (!path.endsWith('/messages') || n >= steps.length) throw Error('unexpected request')
        const step = steps[n++]
        const usage = { input_tokens: 7, output_tokens: 3 }
        const frames = [
          { type: 'message_start', message: { role: 'assistant', content: [], usage } },
          { type: 'content_block_start', index: 0, content_block: step
            ? { type: 'tool_use', id: 'tool_' + n, name: step[0], input: {} }
            : { type: 'text', text: '已核对结果' + n } },
          ...(step ? [{ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(step[1]) } }] : []),
          { type: 'content_block_stop', index: 0 },
          { type: 'message_delta', usage, delta: { stop_reason: step ? 'tool_use' : 'end_turn' } }, { type: 'message_stop' },
        ]
        return new Response(frames.map(f => 'data: ' + JSON.stringify(f) + '\n\n').join(''), { headers: { 'content-type': 'text/event-stream' } })
      }
    }, realpathSync.native(root))
    const page = await app.firstWindow()
    page.setDefaultTimeout(20000)
    const access = page.locator('[data-wb="mode"]')
    const choose = async (level: string) => {
      await access.click()
      await page.locator('[data-policy="' + level + '"]').click()
    }
    const send = async (prompt: string) => {
      const editor = page.getByRole('textbox', { name: '任务输入' })
      await editor.fill(prompt)
      await editor.press('Enter')
    }
    await expect(page.locator('[data-wb="frame"]')).toBeVisible()
    await page.evaluate(() => window.workbench!.connect('offline-test-1234'))
    await page.reload()
    await page.getByRole('button', { name: '选择项目文件夹', exact: true }).click()
    await expect(access).toHaveText('只读分析', { timeout: 20000 })
    await choose('full')
    await expect(access).toHaveText('只读分析')
    await choose('full')
    await expect(access).toHaveText('完全访问')
    await access.click()
    await page.screenshot({ path: info.outputPath('policy.png'), scale: 'css' })
    await page.keyboard.press('Escape')
    await send('创建 one.js 并运行')
    await expect(page.getByText('已核对结果3', { exact: true }).first()).toBeVisible({ timeout: 35000 })
    expect(readFileSync(join(root, 'one.js'), 'utf8')).toBe('console.log(1)')
    await expect(access).toHaveText('完全访问')
    await send('新建 two.md')
    await expect(page.getByText('已核对结果5', { exact: true }).first()).toBeVisible({ timeout: 25000 })
    expect(readFileSync(join(root, 'two.md'), 'utf8')).toBe('second')
    expect(await app.evaluate(() => Reflect.get(globalThis, 'grants'))).toEqual(['完全访问权限', '完全访问权限'])
    await choose('assist')
    await expect(access).toHaveText('帮我批准')
    await choose('edit')
    await expect(access).toHaveText('请求批准')
    await send('新建 three.md')
    await page.getByRole('button', { name: '拒绝', exact: true }).click()
    await expect(page.getByText('已核对结果7', { exact: true }).first()).toBeVisible({ timeout: 20000 })
    expect(existsSync(join(root, 'three.md'))).toBe(false)
    await choose('full')
    await expect(access).toHaveText('完全访问')
    await page.reload()
    await expect(access).toHaveText('只读分析', { timeout: 20000 })
  } finally { await app.close() }
})
