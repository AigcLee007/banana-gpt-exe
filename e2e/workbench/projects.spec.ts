import { launchOffline } from './offline'
import { expect, test } from '@playwright/test'
import { mkdirSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type {} from '../../src/workbench/runtime/contracts'

test('project tasks, drafts and interrupted replies stay with the original login across restart', async ({}, info) => {
  test.setTimeout(90000)
  const profile = info.outputPath('profile')
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  for (const restart of [false, true]) {
    const app = await launchOffline({
      executablePath,
      args: ['--user-data-dir=' + profile, ...(executablePath ? [] : ['.'])],
      env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
    })
    try {
      await app.evaluate(() => {
        const calls: string[] = []
        Reflect.set(globalThis, 'projectCalls', calls)
        globalThis.fetch = async (url, init) => {
          if (url === 'https://vip.aittco.com/v1/models') return Response.json({ data: [{ id: 'gpt-6-astra' }] })
          if (url !== 'https://vip.aittco.com/v1/responses') throw Error('unexpected')
          const { input } = JSON.parse(String(init?.body))
          const who = new Headers(init?.headers).get('Authorization') === 'Bearer offline-first-1234' ? 'A' : 'B'
          calls.push([who, ...input.map((m: { content: string }) => m.content)].join('|'))
          if (input.at(-1).content === '上新宣传短片') return new Response(new ReadableStream({ start(controller) {
            const event = { type: 'response.output_text.delta', delta: '镜头从雨后的茶园开始。' }
            controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`))
          } }), { headers: { 'Content-Type': 'text/event-stream' } })
          return Response.json({ output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text',
            text: who === 'A' ? '以茶山晨雾为主视觉，配合暖白底色与松绿标题。\n\n```tsx\nexport function SpringTea() {\n  return (\n    <main className="spring">\n      <h1>雾起，茶醒。</h1>\n      <p>春山新绿，一盏清香。</p>\n    </main>\n  )\n}\n```\n\n下一步可以调整产品图与标题的位置。' : '电商提案答复' }] }] })
        }
      })
      const page = await app.firstWindow()
      await page.route(/^https?:/, route => route.abort())
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const editor = page.getByRole('textbox', { name: '任务输入' })
      const picker = page.locator('[data-wb="model"]')
      const tree = page.locator('.ats-tree')
      const calls = () => app.evaluate(() => Reflect.get(globalThis, 'projectCalls'))
      const login = async (key: string) => {
        await button('工作台连接').click()
        await page.getByLabel('本站 API Key', { exact: true }).fill(key)
        await button('验证并保存').click()
        await expect(page.getByText('网关返回 1 个模型')).toBeVisible({ timeout: 15000 })
        await button('关闭').click()
        await expect(picker).toContainText('GPT-6 Astra')
      }
      const project = async (name: string) => {
        await button('新建项目').click()
        await page.getByLabel('项目名称').fill(name)
        await button('创建').click()
        await expect(tree).toContainText(name)
      }
      const send = async (text: string) => {
        await picker.click()
        await button('GPT-6 Astra').click()
        await editor.fill(text)
        await editor.press('Enter')
      }
      if (!restart) {
        await expect(editor).toBeVisible()
        await page.evaluate(() => localStorage.setItem('gpt-image-playground', JSON.stringify({ version: 2, state: { settings: { theme: 'dark' } } })))
        await page.reload()
        await login('offline-first-1234')
        await project('茶社')
        await button('项目操作茶社').click()
        await button('重命名').click()
        await page.getByLabel('项目名称').fill('本地工作区')
        await expect(button('保存')).toBeDisabled()
        await page.getByLabel('项目名称').fill('云岫茶社')
        await button('保存').click()
        await button('项目操作云岫茶社').click()
        await button('固定').click()
        await editor.fill('保留包装草稿')
        await button('任务操作未发送草稿').click()
        await button('重命名').click()
        await page.getByLabel('任务名称').fill('茶礼包装')
        await button('保存').click()
        await button('搜索').click()
        await page.getByLabel('搜索项目或任务').fill('礼包')
        await button('草稿').click()
        await expect(tree).toContainText('茶礼包装')
        await button('有回复').click()
        await expect(page.getByText('没有匹配的项目或任务')).toBeVisible()
        await button('退出搜索').click()
        await button('任务操作茶礼包装').click()
        await button('归档').click()
        await expect(editor).toHaveValue('')
        await expect(tree).not.toContainText('茶礼包装')
        await send('春茶官网设计与开发')
        await expect(page.locator('.ats-code code')).toContainText('雾起')
        await editor.fill('把标题改成松绿色')
        const terminal = page.getByRole('tab', { name: '终端' })
        const replay = page.getByRole('region', { name: '工具回放' })
        await terminal.click()
        await replay.getByText('开始回放').click()
        await expect(replay.getByText('继续模拟')).toBeVisible()
        const activity = page.getByRole('region', { name: '本任务工具记录' })
        await expect(activity).toContainText('已暂停')
        await activity.getByText('检查画布尺寸').click()
        await expect(activity.getByText(/1920 × 1080/)).toBeVisible()
        await page.getByRole('tab', { name: '预览' }).click()
        await button('切换预览区').click()
        await activity.getByRole('button', { name: '在终端查看' }).click()
        await expect(terminal).toHaveAttribute('aria-selected', 'true')
        await expect(replay.locator('summary').filter({ hasText: '检查画布尺寸' })).toBeFocused()
        await expect(replay.getByText(/1920 × 1080/)).toBeVisible()
        const paused = await page.evaluate(() => {
          const key = Object.keys(localStorage).find(k => k.startsWith('workbench:example:'))!
          return localStorage.getItem(key)!
        })
        expect((await page.evaluate(id => window.workbench!.replay(id, 0), paused)).at(-1)?.kind).toBe('run.paused')
        await page.locator('[data-wb="new"]').click()
        await expect(editor).toHaveValue('')
        await terminal.click()
        await expect(replay.getByText('开始回放')).toBeVisible()
        await expect(activity).toHaveCount(0)
        expect(await page.evaluate(id => window.workbench!.replay(id, 0), paused)).toEqual([])
        await expect(page.evaluate(id => window.workbench!.resumeExample(id), paused)).rejects.toThrow()
        await page.evaluate(id => window.workbench!.stop(id), paused)
        await send('上新宣传短片')
        await expect(page.getByText('镜头从雨后的茶园开始。')).toBeVisible()
        await button('任务操作上新宣传短片').click()
        await expect(button('归档')).toBeDisabled()
        await button('项目操作云岫茶社').click()
        await expect(button('归档项目')).toBeDisabled()
        await button('打开云岫茶社 · 春茶官网设计与开发').click()
        await expect(editor).toHaveValue('把标题改成松绿色')
        await terminal.click()
        await replay.getByText('继续模拟').click()
        await expect(replay.getByRole('status')).toContainText('回放完成')
        await expect(activity).toContainText('生成构图预览')
        await page.getByRole('tab', { name: '素材' }).click()
        const composition = page.getByRole('img', { name: /离线示例构图/ })
        await expect(composition).toHaveJSProperty('naturalWidth', 480)
        await expect(composition).toBeVisible()
        await page.screenshot({ path: info.outputPath('composition.png') })
        await expect(picker).toContainText('GPT-6 Astra')
        await login('offline-second-1234')
        await expect(activity).toHaveCount(0)
        await expect(composition).toHaveCount(0)
        await expect(tree).not.toContainText('云岫茶社')
        await expect(editor).toHaveValue('')
        await project('电商主图设计')
        await send('商品首图方案')
        await expect(page.getByText('电商提案答复')).toBeVisible()
        await editor.fill('第二个账户的草稿')
        await button('本地工作区').click()
        expect(await calls()).toEqual(['A|春茶官网设计与开发', 'A|上新宣传短片', 'B|商品首图方案'])
      } else {
        await expect(editor).toHaveValue('第二个账户的草稿')
        await expect(tree).not.toContainText('云岫茶社')
        await login('offline-first-1234')
        await expect(editor).toHaveValue('把标题改成松绿色')
        await page.getByRole('tab', { name: '素材' }).click()
        // Re-entering the same key restores text, but creates a new credential revision.
        await expect(page.getByText(/暂无示例素材。在终端/)).toBeVisible()
        await expect(page.getByRole('img', { name: /离线示例构图/ })).toHaveCount(0)
        await page.getByRole('tab', { name: '预览' }).click()
        await expect(tree).not.toContainText('电商主图设计')
        await expect(page.locator('.ats-code code')).toContainText('雾起')
        await expect(tree.locator('.ats-project').first()).toContainText('云岫茶社')
        await page.mouse.move(1, 1)
        await page.screenshot({path: info.outputPath('project.png')})
        const directory = info.outputPath('春茶官网')
        mkdirSync(directory)
        for (const name of ['src', 'public']) mkdirSync(join(directory, name))
        for (const name of ['.env', 'index.html', 'package.json', 'draft.css']) writeFileSync(join(directory, name), 'hidden-body')
        await app.evaluate(({ dialog, BrowserWindow }, root) => {
          let attempt = 0
          dialog.showOpenDialog = async (parent, options) => {
            if (parent !== BrowserWindow.getAllWindows()[0] || options?.properties?.join() !== 'openDirectory') throw Error('unexpected picker')
            attempt++
            if (attempt === 2) return { canceled: true, filePaths: [] }
            return { canceled: false, filePaths: [root] }
          }
        }, realpathSync.native(directory))
        await button('选择项目文件夹').click()
        await expect(editor).toHaveValue('把标题改成松绿色')
        await expect(tree.locator('.ats-project').first().locator('.ats-n')).toHaveAttribute('title', '云岫茶社 · 本机文件夹 春茶官网')
        await button('春茶官网 项目只读').click()
        const heading = page.getByRole('heading', { name: '春茶官网', exact: true })
        await expect(heading).toBeVisible()
        const files = page.getByRole('list', { name: '目录预览' })
        await expect(files).toHaveCount(0)
        await button('预览目录').click()
        await expect(files.locator('li')).toHaveCount(5)
        await expect(files).not.toContainText(/\.env|hidden-body/)
        renameSync(join(directory, 'draft.css'), join(directory, 'theme.css'))
        await button('刷新预览').click()
        await expect(files.getByText('theme.css')).toBeVisible()
        await expect(files.locator('li').filter({ hasText: 'draft.css' })).toContainText('移除')
        await expect(files.locator('li').filter({ hasText: 'theme.css' })).toContainText('新增')
        await page.mouse.move(1, 1)
        await page.screenshot({ path: info.outputPath('folder.png') })
        await button('只看变化').click()
        await expect(files.locator('li')).toHaveCount(2)
        await button('显示全部').click()
        await expect(files.locator('li')).toHaveCount(6)
        unlinkSync(join(directory, 'theme.css'))
        mkdirSync(join(directory, 'theme.css'))
        await button('刷新预览').click()
        await expect(files.locator('li').filter({ hasText: 'theme.css' })).toHaveCount(1)
        await expect(files.getByText('文件 → 文件夹')).toBeVisible()
        await expect(page.getByText('新增 0 · 移除 0 · 类型变化 1')).toBeVisible()
        const extra = Array.from({ length: 250 }, (_, i) => join(directory, `item-${i}.txt`))
        for (const path of extra) writeFileSync(path, '', { flag: 'wx' })
        await button('刷新预览').click()
        await expect(files.locator('li')).toHaveCount(50)
        await expect(page.getByText('已达到 50 项显示上限')).toBeVisible()
        await expect(button('只看变化')).toHaveCount(0)
        for (const path of extra) unlinkSync(path)
        await button('刷新预览').click()
        await expect(files.locator('li')).toHaveCount(5)
        await expect(button('只看变化')).toHaveCount(0)
        await button('更换目录').click()
        await expect(button('更换目录')).toBeEnabled()
        await expect(heading).toBeVisible()
        await expect(files.getByText('theme.css')).toBeVisible()
        await expect(page.locator('#atstudio')).not.toContainText(directory)
        await button('解除绑定').click()
        await expect(files).toHaveCount(0)
        await button('选择文件夹').click()
        await expect(heading).toBeVisible()
        await button('预览目录').click()
        await expect(files.locator('li')).toHaveCount(5)
        await expect(button('只看变化')).toHaveCount(0)
        // Windows can briefly hold the fixture after enumeration. A persistent
        // lock must still fail the test, and other errors must surface immediately.
        await expect.poll(() => {
          try { renameSync(directory, directory + '-old'); return true }
          catch (error) {
            if (process.platform !== 'win32' || (error as NodeJS.ErrnoException).code !== 'EPERM') throw error
            return false
          }
        }, { timeout: 2000 }).toBe(true)
        mkdirSync(directory)
        await button('刷新预览').click()
        await expect(files).toHaveCount(0)
        await expect(page.getByText('目录已变化或无法访问，请重新选择。')).toBeVisible()
        await button('选择文件夹').click()
        await expect(heading).toBeVisible()
        await button('项目操作云岫茶社').click()
        await expect(button('取消固定')).toBeVisible()
        await button('归档项目').click()
        await expect(tree).not.toContainText('云岫茶社')
        await page.getByRole('tab', {name:'变更'}).click()
        await expect(button('选择文件夹')).toBeVisible()
        await expect(editor).toHaveValue('')
        await page.reload()
        await button('已归档（1）').click()
        await button('恢复项目云岫茶社').click()
        await expect(editor).toHaveValue('把标题改成松绿色')
        await expect(button('春茶官网 项目只读')).toBeVisible()
        await expect(tree.locator('.ats-project').first()).toContainText('云岫茶社')
        await button('恢复云岫茶社 · 茶礼包装').click()
        await expect(editor).toHaveValue('保留包装草稿')
        await expect(button('已归档（1）')).toHaveCount(0)
        await tree.locator('.ats-pages').getByText('上新宣传短片').click()
        await expect(page.getByText('镜头从雨后的茶园开始。')).toBeVisible()
        await expect(page.locator('.ats-turn > small')).toContainText(/中断|变更/)
        await expect(editor).toHaveValue('')
        await expect(button('发送消息')).toBeDisabled()
        expect(await calls()).toEqual([])
        expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toMatch(/云岫茶社|第二个账户的草稿|松绿色|offline-first/)
        // The isolated profile is discarded after this test. Measure the bridge and
        // encrypted SQLite write, excluding rendering, with identical history.
        const metrics = await page.evaluate(async () => {
          const api = window.workbench!
          const { session, data } = await api.openWorkspace()
          const task = data!.tasks.find(t => t.id === data!.active)!
          task.turns.push({ prompt: 'long', answer: 'x'.repeat(1024 * 1024), status: 'done', error: '' })
          await api.saveWorkspace(session, data!)
          const full: number[] = [], draft: number[] = []
          for (let i = 0; i < 11; i++) {
            task.draft = `完整${i}`
            const start = performance.now()
            await api.saveWorkspace(session, data!)
            const mid = performance.now()
            await api.saveDraft(session, task.id, `草稿${i}`)
            full.push(mid - start)
            draft.push(performance.now() - mid)
          }
          const reopened = await api.openWorkspace()
          const current = reopened.data!.tasks.find(t => t.id === task.id)!
          const benchmarkDraft = current.draft
          current.turns.push({ prompt: '接续', answer: '', status: 'running', error: '' })
          await api.saveWorkspace(reopened.session, reopened.data!)
          await api.saveReply(reopened.session, task.id, { count: current.turns.length, offset: 0, delta: '🌱', status: 'running', error: '' })
          await api.saveDraft(reopened.session, task.id, '下一条')
          const checkpoint = await api.openWorkspace()
          const partial = checkpoint.data!.tasks.find(t => t.id === task.id)!.turns.at(-1)!
          await api.saveReply(checkpoint.session, task.id, { count: current.turns.length, offset: 2, delta: '春茶', status: 'done', error: '' })
          const saved = (await api.openWorkspace()).data!.tasks.find(t => t.id === task.id)!
          return { fullMs: full.sort((a,b) => a-b)[5], draftMs: draft.sort((a,b) => a-b)[5],
            length: saved.turns.at(-2)!.answer.length, reply: saved.turns.at(-1), partial, benchmarkDraft, value: saved.draft }
        })
        expect(metrics).toMatchObject({ length: 1048576, benchmarkDraft: '草稿10', value: '下一条',
          partial: { answer: '🌱', status: 'running' }, reply: { answer: '🌱春茶', status: 'done' } })
        console.log('1 MiB workspace median round trip', metrics.fullMs, metrics.draftMs)
      }
    } finally { await app.close() }
  }
})
