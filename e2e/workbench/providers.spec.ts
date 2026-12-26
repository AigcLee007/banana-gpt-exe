import { launchOffline } from './offline'
import { expect, test } from '@playwright/test'

test('one site login switches between three native text protocols with history', async ({}, info) => {
  test.setTimeout(60000)
  const app = await launchOffline({ args: ['--user-data-dir=' + info.outputPath('profile'), 'e2e/workbench/providers.fixture.cjs'],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' } })
  try {
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setContentSize(1568, 986)
      const history: string[][] = []
      Reflect.set(globalThis, 'historyLog', history)
      globalThis.fetch = async (url, init) => {
        if (new Headers(init?.headers).get('Authorization') !== 'Bearer offline-unified-4510') throw Error('wrong login')
        if (url === 'https://vip.aittco.com/v1/models') {
          const ids = ['gpt-6-astra', 'offline-claude', 'unknown']
          if (!Reflect.get(globalThis, 'revoked')) ids.push('offline-gemini')
          return Response.json({ data: ids.map(id => ({ id })) })
        }
        const body = JSON.parse(String(init?.body))
        const events = (...frames: object[]) => new Response(frames.map(f => `data: ${JSON.stringify(f)}\n\n`).join(''),
          { headers: { 'Content-Type': 'text/event-stream' } })
        history.push((body.input ?? body.messages ?? body.contents).map((m: { content?: string, parts: { text: string }[] }) => m.content ?? m.parts[0].text))
        if (url === 'https://vip.aittco.com/v1/responses') return events({ type: 'response.completed', response: { output: [
          { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '一盏春山，满室茶香。' }] }] } })
        if (url === 'https://vip.aittco.com/v1/messages') return events(
          { type: 'message_start', message: { role: 'assistant', content: [] } },
          { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
          { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '从山间的第一缕晨雾，到杯中的第一口鲜。' } },
          { type: 'content_block_stop', index: 0 }, { type: 'message_delta', delta: { stop_reason: 'end_turn' } }, { type: 'message_stop' })
        if (url !== 'https://vip.aittco.com/v1beta/models/offline-gemini:streamGenerateContent?alt=sse') throw Error('wrong path')
        return events({ candidates: [{ content: { parts: [{ text: '首屏组件已整理好，可以在右侧查看。\n\n```tsx\nexport function SpringTea() {\n  return (\n    <header>\n      <h1>一盏春山，满室茶香。</h1>\n      <p>从山间的第一缕晨雾，\n        到杯中的第一口鲜。</p>\n    </header>\n  )\n}\n```' }] }, finishReason: 'STOP' }] })
      }
    })
    const page = await app.firstWindow()
    await page.route(/^https?:/, route => route.abort())
    await page.getByRole('button', { name: '工作台连接' }).click()
    await page.getByLabel('本站 API Key', { exact: true }).fill('offline-unified-4510')
    await page.getByRole('button', { name: '验证并保存' }).click()
    await expect(page.getByText('网关返回 4 个模型')).toBeVisible({ timeout: 15000 })
    await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click()
    const picker = page.locator('[data-wb="model"]')
    const menu = page.locator('[data-wb="menu"]')
    const prompt = page.getByRole('textbox', { name: '任务输入' })
    const questions = ['给春茶官网写一句标题', '再配一句副标题', '把它们写成 React 首屏组件']
    const answers = ['一盏春山，满室茶香。', '从山间的第一缕晨雾，到杯中的第一口鲜。', '首屏组件已整理好，可以在右侧查看。']
    for (const [i, name] of ['GPT-6 Astra', 'Claude Sonnet', 'Gemini Pro'].entries()) {
      await picker.click()
      await menu.getByRole('button', { name }).click()
      await prompt.fill(questions[i])
      await prompt.press('Enter')
      await expect(page.locator('.ats-text').filter({ hasText: answers[i] })).toBeVisible()
    }
    const calls = () => app.evaluate(() => Reflect.get(globalThis, 'historyLog'))
    const all = [questions[0], answers[0], questions[1], answers[1], questions[2]]
    expect(await calls()).toEqual([all.slice(0, 1), all.slice(0, 3), all])
    await picker.click()
    await expect(menu.getByRole('button', { name: 'Gemini Pro' })).toHaveAttribute('aria-pressed', 'true')
    await expect(menu).not.toContainText('unknown')
    await page.mouse.move(1, 1)
    await page.screenshot({ path: info.outputPath('models.png') })
    await page.keyboard.press('Escape')
    await app.evaluate(() => Reflect.set(globalThis, 'revoked', true))
    await prompt.fill('再给一个版本')
    await prompt.press('Enter')
    await expect(page.getByText(/当前账户未授权此文本模型/)).toBeVisible()
    await picker.click()
    await expect(picker).toContainText('GPT-6 Astra')
    await expect(menu).not.toContainText('Gemini Pro')
    expect(await calls()).toHaveLength(3)
  } finally { await app.close() }
})
