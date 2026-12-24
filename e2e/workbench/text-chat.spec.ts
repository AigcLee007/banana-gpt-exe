import { launchOffline } from './offline'
import { expect, test } from '@playwright/test'
import type {} from '../../src/workbench/runtime/contracts'

test('new workspace sends selected text in place, stops and restores without replay', async ({}, info) => {
  test.setTimeout(60000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const app = await launchOffline({
    executablePath,
    args: ['--user-data-dir=' + info.outputPath('profile'), ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
  })
  try {
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setContentSize(1568, 986)
      const calls: string[] = []
      Reflect.set(globalThis, 'textCalls', calls)
      globalThis.fetch = async (url, init) => {
        if (new Headers(init?.headers).get('Authorization') !== 'Bearer offline-workbench-1234') throw Error('wrong account')
        if (url === 'https://vip.aittco.com/v1/models') return Response.json({ data: [
          { id: 'gpt-6-astra' }, { id: 'gpt-6.1-sol' }, { id: 'unverified' },
        ] })
        if (url !== 'https://vip.aittco.com/v1/responses') throw Error('unexpected')
        const body = JSON.parse(String(init?.body))
        calls.push([body.model, ...body.input.map((item: { content: string }) => item.content)].join('|'))
        if (calls.length === 4) return Response.json({ output: [{ type: 'message', role: 'assistant',
          content: [{ type: 'output_text', text: '```tsx\nexport function SpringTea() {\n  return <h1>新标题</h1>\n}\n```\n```CSS\n.new {}\n```' }] }] })
        if (calls.length === 2) return new Response(new ReadableStream({ start(controller) {
          const delta = { type: 'response.output_text.delta', delta: '可以从茶园晨雾的特写开始。' }
          controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(delta)}\n\n`))
          init!.signal!.addEventListener('abort', () => calls.push('cancelled'))
        } }), { headers: { 'Content-Type': 'text/event-stream' } })
        return Response.json({ output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text',
          text: '一盏春山，满室茶香。\n\n首屏以清晨的茶山为主视觉，右侧放一罐新茶。暖白底色搭配松绿色标题，留出呼吸感。\n\n```tsx\nexport function SpringTea() {\n  return (\n    <main className=\"spring\">\n      <h1>一盏春山，满室茶香。</h1>\n      <p>新茶上市，尝一口春天。</p>\n      <a href=\"#collection\">探索春茶系列</a>\n    </main>\n  )\n}\n```\n\n这是首页首屏的组件草稿，可以继续调整文案和布局。\n```css\n.old {}\n```\n```css\n.other {}\n```' }] }] })
      }
    })
    const page = await app.firstWindow()
    await page.route(/^https?:/, route => route.abort())
    const shell = page.locator('[data-wb="frame"]')
    await expect(shell).toBeVisible()
    await page.evaluate(async () => {
      await window.workbench!.connect('offline-workbench-1234')
      localStorage.setItem('gpt-image-playground', JSON.stringify({ version: 2, state: { settings: { theme: 'dark' } } }))
    })
    await page.reload()
    const picker = page.locator('[data-wb="model"]')
    const menu = page.locator('[data-wb="menu"]')
    const prompt = page.getByRole('textbox', { name: '任务输入' })
    const calls = () => app.evaluate(() => Reflect.get(globalThis, 'textCalls'))
    await expect(picker).toHaveText('选择模型')
    await prompt.fill('春茶官网设计提案')
    await expect(page.getByRole('button', { name: '发送消息' })).toBeDisabled()
    await picker.click()
    await expect(menu.getByText('GPT-6 Astra')).toBeFocused()
    await expect(menu).not.toContainText('unverified')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect(picker).toHaveText('GPT-6.1 Sol')
    await prompt.press('Enter')
    const answer = shell.locator('.ats-text').filter({ hasText: '一盏春山' })
    await expect(answer).toBeVisible()
    await expect.poll(calls).toEqual(['gpt-6.1-sol|春茶官网设计提案'])
    await expect(shell.locator('.ats-code code')).toContainText('<main className="spring">')
    await expect(shell.locator('main.spring')).toHaveCount(0)
    await picker.click()
    await expect(menu.getByText('GPT-6.1 Sol')).toHaveAttribute('aria-pressed', 'true')
    await page.mouse.move(1, 1)
    await page.screenshot({path: info.outputPath('workbench.png')})
    await page.keyboard.press('Escape')
    await expect(picker).toBeFocused()
    await prompt.fill('再写一段短片脚本')
    await prompt.press('Enter')
    await expect(shell.getByText('可以从茶园晨雾的特写开始。')).toBeVisible()
    await expect(shell.getByText(/旧版客户端可能无法读取/)).toBeVisible()
    await page.getByRole('button', { name: '停止生成' }).click()
    await expect(shell.getByText(/旧版客户端可能无法读取/)).toHaveCount(0)
    await expect.poll(calls).toHaveLength(3)
    expect((await calls())[1]).toMatch(/^gpt-6.1-sol\|春茶官网设计提案\|一盏春山.*\|再写一段短片脚本$/s)
    expect((await calls())[2]).toBe('cancelled')
    await prompt.fill('简化组件')
    await prompt.press('Enter')
    await page.getByRole('tab', { name: '变更' }).click()
    const diff = page.getByRole('region', { name: '回复代码对比' })
    await expect(diff).toContainText('+1 −7')
    await expect(diff.locator('[data-edit=add]')).toContainText('2+   return <h1>新标题</h1>')
    await expect(diff.locator('[data-edit=remove]').first()).toContainText('2−   return (')
    await expect(diff.locator('h1')).toHaveCount(0)
    await diff.getByRole('combobox', { name: '本次' }).selectOption('1')
    await expect(diff).toContainText('.old {}')
    await expect(diff).toContainText('.new {}')
    await diff.getByRole('combobox', { name: '上次' }).selectOption('2')
    await expect(diff).toContainText('.other {}')
    await page.getByRole('tab', { name: '预览' }).click()
    await page.getByRole('combobox', { name: '预览片段' }).selectOption('1')
    await expect(shell.locator('.ats-code code')).toHaveText('.new {}')
    await page.getByRole('tab', { name: '变更' }).click()
    await expect(diff).toContainText('.other {}')
    await page.screenshot({ path: info.outputPath('code-changes.png') })
    await page.reload()
    await page.locator('.ats-pages').getByText('春茶官网设计提案').click()
    await expect(answer).toBeVisible()
    await expect(picker).toHaveText('选择模型')
    await page.getByRole('tab', { name: '变更' }).click()
    await expect(diff).toContainText('+1 −7')
    expect(await calls()).toHaveLength(4)
    await page.locator('[data-wb="new"]').click()
    await expect(answer).toHaveCount(0)
    await expect(diff).toHaveCount(0)
  } finally { await app.close() }
})
