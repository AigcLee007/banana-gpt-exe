import { _electron, expect, test } from '@playwright/test'
import type {} from '../../src/workbench/runtime/contracts'

test('classic tools keep legacy text separate from imported image credentials', async ({}, info) => {
  const app = await _electron.launch({ args: ['--user-data-dir=' + info.outputPath('profile'), '.'],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' } })
  try {
    await app.evaluate(() => {
      const images: string[] = []
      Reflect.set(globalThis, 'images', images)
      globalThis.fetch = async (url, init) => {
        if (new Headers(init?.headers).get('Authorization') !== 'Bearer offline-images-2222') throw Error('wrong login')
        if (url === 'https://vip.aittco.com/v1/models') return Response.json({ data: [{ id: 'gemini-3-pro-image-preview' }] })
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
    await page.evaluate(async () => {
      await window.workbench!.importProfile('offline-images-2222')
      const old = { id: 'old', name: '旧配置', provider: 'openai', baseUrl: 'https://vip.aittco.com', apiKey: 'offline-text-1111' }
      localStorage.setItem('gpt-image-playground', JSON.stringify({ version: 2, state: { settings: {
        ...old, profiles: [old], activeProfileId: old.id, agentImageModel: 'gemini-3-pro-image-preview', agentEnterSubmit: true,
      }, dismissedCodexCliPrompts: [old.baseUrl + '\n' + old.apiKey] } }))
    })
    await page.reload()
    await open.click()
    await page.evaluate(() => {
      let turn = 0
      const original = window.fetch
      window.fetch = async (url, init) => {
        if (String(url) !== '/desktop-api-proxy') return original(url, init)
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
