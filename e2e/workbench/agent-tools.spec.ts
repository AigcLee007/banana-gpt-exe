import { launchOffline } from './offline'
import { expect, test } from '@playwright/test'
import type {} from '../../src/workbench/runtime/contracts'

for (const unified of [false, true]) test(unified ? 'classic unified account handles title and two tool results without legacy credentials'
  : 'classic tools keep legacy text separate from imported image credentials', async ({}, info) => {
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const launch = () => launchOffline({ executablePath,
    args: ['--user-data-dir=' + info.outputPath('profile'), ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' } })
  let app = await launch()
  try {
    await app.evaluate(() => {
      const images: string[] = []
      Reflect.set(globalThis, 'images', images)
      const turns: string[][] = []
      Reflect.set(globalThis, 'turns', turns)
      globalThis.fetch = async (url, init) => {
        if (new Headers(init?.headers).get('Authorization') !== 'Bearer offline-images-2222') throw Error('wrong login')
        if (url === 'https://vip.aittco.com/v1/models') return Response.json({ data: ['gemini-3-pro-image-preview', 'gpt-6-astra', 'gpt-6.1-sol'].map(id => ({ id })) })
        if (url === 'https://vip.aittco.com/v1/responses') {
          const body = JSON.parse(String(init?.body))
          if (body.tools) turns.push(body.input.filter((item: { type: string }) => item.type === 'function_call_output')
            .map((item: { call_id: string }) => item.call_id))
          const n = body.tools ? turns.length : 0
          if (n > 4) return new Promise<Response>((_, reject) => {
            init!.signal!.addEventListener('abort', () => {
              Reflect.set(globalThis, 'abortedTurn', n)
              reject(Error('cancelled'))
            }, { once: true })
          })
          if (n > 3) return new Response(null, { status: 502 })
          return Response.json({ status: 'completed', output: [n === 1 || n === 2 ?
            { type: 'function_call', name: 'generate_image', call_id: 'c' + n, arguments: JSON.stringify({ id: 'i' + n, prompt: 'cup' + n }) }
            : { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: n ? '两次生成完成' : '<title>茶杯设计</title>' }] }] })
        }
        if (url !== 'https://vip.aittco.com/v1beta/models/gemini-3-pro-image-preview:generateContent') throw Error('wrong route')
        images.push(JSON.parse(String(init?.body)).contents[0].parts[0].text)
        if (images.length > 3) return new Response(null, { status: 502 })
        const data = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
        return Response.json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data } }] } }] })
      }
    })
    const page = await app.firstWindow()
    await page.route(/^https?:/, route => route.abort())
    const open = page.locator('[data-wb="nav"],[data-wb="top"]').getByRole('button', { name: '打开经典 Agent' })
    await expect(open).toBeVisible()
    await page.evaluate(async unified => {
      await window.workbench!.importProfile('offline-images-2222')
      const old = { id: 'old', name: '旧配置', provider: 'openai', baseUrl: 'https://vip.aittco.com', apiKey: unified ? '' : 'offline-text-1111' }
      localStorage.setItem('gpt-image-playground', JSON.stringify({ version: 2, state: { settings: {
        ...old, profiles: [old], activeProfileId: old.id, agentImageModel: 'gemini-3-pro-image-preview', agentEnterSubmit: true,
      }, dismissedCodexCliPrompts: [old.baseUrl + '\n' + old.apiKey] } }))
    }, unified)
    await page.reload()
    await open.click()
    await page.evaluate(() => {
      let turn = 0
      const original = window.fetch
      window.fetch = async (url, init) => {
        if (String(url) !== '/desktop-api-proxy') return original(url, init)
        Reflect.set(window, 'legacyAttempt', true)
        const headers = new Headers(init?.headers)
        if (!headers.get('X-Desktop-Api-Target')?.endsWith('/responses') || headers.get('Authorization') !== 'Bearer offline-text-1111') throw Error('wrong text login')
        const title = !JSON.parse(String(init?.body)).tools
        const n = title ? 0 : ++turn
        Reflect.set(window, 'textTurns', turn)
        const name = n !== 3 ? 'generate_image' : 'generate_image_batch'
        const args = n !== 3 ? { id: 'a', prompt: 'cup' } : { images: [{ id: 'b', prompt: 'tea' }, { id: 'c', prompt: 'leaf' }] }
        return Response.json({ output: [n % 2 ? { type: 'function_call', name, call_id: 'call' + n, arguments: JSON.stringify(args) }
          : { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '完成第' + n + '步' }] }] })
      }
    })
    await page.locator('[data-agent-tool-billing]').getByRole('checkbox').check()
    const prompt = page.locator('[data-input-bar] [contenteditable=true]').first()
    if (unified) {
      await page.getByLabel('工作台扣费范围').selectOption('all')
      await expect(page.getByText(/统一从/)).toBeVisible()
      await prompt.fill('生成两个杯子')
      await prompt.press('Enter')
      await expect(page.getByText('两次生成完成', { exact: true }).first()).toBeVisible({ timeout: 8000 })
      await expect(page.getByText('茶杯设计', { exact: true }).first()).toBeVisible()
      expect(await app.evaluate(() => Reflect.get(globalThis, 'images'))).toEqual(['cup1', 'cup2'])
      await prompt.fill('再来一次')
      await prompt.press('Enter')
      await expect(page.getByText(/未能确认工作台请求结果/).first()).toBeVisible()
      expect(await app.evaluate(() => Reflect.get(globalThis, 'turns'))).toEqual([[], ['c1'], ['c1', 'c2'], ['c1', 'c2']])
      expect(await page.evaluate(() => Reflect.get(window, 'legacyAttempt'))).toBeUndefined()
      for (const n of [5, 6, 7]) {
        await prompt.fill('等待第' + n + '轮')
        await prompt.press('Enter')
        await expect.poll(() => app.evaluate(() => Reflect.get(globalThis, 'turns').length)).toBe(n)
        if (n === 5) await page.getByRole('button', { name: '停止生成', exact: true }).first().click()
        if (n === 6) {
          await page.evaluate(() => window.workbench!.disconnect())
          await expect(page.getByText(/工作台账户已变更/).first()).toBeVisible()
          await page.evaluate(() => window.workbench!.importProfile('offline-images-2222'))
          await page.getByRole('button', { name: '选择生图账户' }).click()
          await expect(page.getByText(/统一从/)).toBeVisible()
        }
        if (n < 7) await expect.poll(() => app.evaluate(() => Reflect.get(globalThis, 'abortedTurn'))).toBe(n)
      }
      await app.close()
      app = await launch()
      await app.evaluate(() => {
        Reflect.set(globalThis, 'posts', 0)
        globalThis.fetch = async (_, init) => {
          if (init?.method === 'POST') Reflect.set(globalThis, 'posts', Reflect.get(globalThis, 'posts') + 1)
          return Response.json({ data: [] })
        }
      })
      const restored = await app.firstWindow()
      await restored.locator('[data-wb="nav"],[data-wb="top"]').getByRole('button', { name: '打开经典 Agent' }).click()
      await expect(restored.getByText(/上次请求已中断，未自动重发/).first()).toBeVisible()
      await expect(restored.getByLabel('工作台扣费范围')).toHaveValue('all')
      await expect(restored.getByText(/请重新选择工作台生图账户/).first()).toBeVisible()
      expect(await app.evaluate(() => Reflect.get(globalThis, 'posts'))).toBe(0)
      return
    }
    for (const n of [2, 4]) {
      await prompt.fill('生图' + n)
      await prompt.press('Enter')
      await expect(page.getByText('完成第' + n + '步', { exact: true }).first()).toBeVisible({ timeout: 8000 })
    }
    expect((await app.evaluate(() => Reflect.get(globalThis, 'images'))).sort()).toEqual(['cup', 'leaf', 'tea'])
    await prompt.fill('模拟结果未知')
    await prompt.press('Enter')
    await expect(page.getByText(/请先核对本站记录/).first()).toBeVisible()
    await page.evaluate(() => window.workbench!.disconnect())
    await prompt.fill('失效账户')
    await prompt.press('Enter')
    await expect(page.getByText(/工作台生图账户或模型已变更/).first()).toBeVisible()
    expect(await page.evaluate(() => Reflect.get(window, 'textTurns'))).toBe(5)
    expect(await app.evaluate(() => Reflect.get(globalThis, 'images').length)).toBe(4)
    expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('offline-images-')
  } finally { await app.close() }
})
