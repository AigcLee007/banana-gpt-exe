import { test, expect } from '@playwright/test'
import { writeFileSync, mkdirSync, readFileSync, realpathSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { launchOffline } from './offline'
import type {} from '../../src/workbench/runtime/contracts'

test('trusted host runs npm and git, serves real build and stops from the terminal', async ({}, info) => {
  test.setTimeout(150000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const root = info.outputPath('授权工程')
  mkdirSync(root, { recursive: true })
  const probe = createServer()
  await new Promise<void>(resolve => probe.listen(0, '127.0.0.1', resolve))
  const port = (probe.address() as { port: number }).port
  await new Promise<void>(resolve => probe.close(() => resolve()))
  mkdirSync(join(root, 'lib'))
  writeFileSync(join(root, 'lib/package.json'), JSON.stringify({ name: 'test-lib', version: '1.0.0' }))
  writeFileSync(join(root, 'lib/index.js'), 'module.exports = "installed"')
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'test-project', version: '1.0.0',
    scripts: { build: 'node build.js', start: 'node serve.js' }, dependencies: { 'test-lib': 'file:./lib' } }))
  writeFileSync(join(root, 'build.js'), [
    'const fs = require("fs")',
    'fs.mkdirSync("dist")',
    'fs.copyFileSync("entry.js", "dist/entry.js")',
  ].join('\n'))
  writeFileSync(join(root, 'entry.js'), 'require("fs").writeFileSync("result.txt",require("test-lib"))')
  writeFileSync(join(root, 'serve.js'), 'require("http").createServer((_,r)=>r.end(require("fs").readFileSync("result.txt"))).listen(+process.env.PORT,"127.0.0.1")')
  const app = await launchOffline({
    executablePath, args: ['--user-data-dir=' + info.outputPath('profile'), ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1', AITTCO_WORKBENCH_AGENT_PREVIEW: '1' },
  }, port)
  try {
    await app.evaluate(({ dialog }, { directory, port }) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] })
      const grants: string[] = []
      Reflect.set(globalThis, 'grants', grants)
      Reflect.set(dialog, 'showMessageBox', async (_parent: unknown, opts: {title: string}) => {
        grants.push(opts.title)
        return { response: grants.length === 1 ? 0 : 1, checkboxChecked: false }
      })
      let n = 0
      const steps = [
        ['project_command', { action: 'run', program: 'npm', args: ['install', '--offline'], port: 0 }],
        ['project_command', { action: 'run', program: 'npm', args: ['run', 'build'], port: 0 }],
        ['project_command', { action: 'run', program: 'node', args: ['dist/entry.js'], port: 0 }],
        ['project_command', { action: 'run', program: 'git', args: ['init'], port: 0 }],
        ['project_command', { action: 'start', program: 'npm', args: ['start'], port }],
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
    }, { directory: realpathSync.native(root), port })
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
    await choose('host')
    await expect(access).toHaveText('只读分析')
    await choose('host')
    await expect(access).toHaveText('本机终端')
    await send('安装、构建、初始化仓库并启动服务')
    await expect(page.getByText('已核对结果6', { exact: true }).first()).toBeVisible({ timeout: 70000 })
    expect(readFileSync(join(root, 'result.txt'), 'utf8')).toBe('installed')
    expect(readFileSync(join(root, '.git/HEAD'), 'utf8')).toContain('refs/heads/')
    const url = 'http://127.0.0.1:' + port
    expect(await (await fetch(url)).text()).toBe('installed')
    await page.getByRole('button', { name: '查看命令输出' }).first().click()
    const stop = page.getByRole('button', { name: '停止项目服务' })
    await expect(stop).toBeVisible()
    await page.getByRole('button', { name: '打开交互终端' }).click()
    const input = page.getByRole('textbox', { name: '本机命令' })
    await input.fill('set DEMO=terminal')
    await input.press('Enter')
    await expect(input).toHaveValue('')
    await input.fill('echo %DEMO%-verified')
    await input.press('Enter')
    await expect(page.locator('pre').filter({ hasText: 'terminal-verified' })).toBeVisible()
    await page.screenshot({ path: info.outputPath('host.png'), scale: 'css' })
    await page.getByRole('button', { name: '停止终端', exact: true }).click()
    await expect(input).toBeHidden()
    await stop.click()
    await expect(page.getByText('没有运行中的项目服务')).toBeVisible()
    await expect(fetch(url)).rejects.toThrow()
    await page.reload()
    await expect(access).toHaveText('只读分析', { timeout: 20000 })
  } finally { await app.close() }
})
