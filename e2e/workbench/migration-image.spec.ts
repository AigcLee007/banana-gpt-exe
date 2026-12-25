import { expect, test } from '@playwright/test'
import { launchOffline } from './offline'
import type {} from '../../src/workbench/runtime/contracts'

test('migration image: advanced options reach the fixed endpoint and survive history reuse', async ({}, info) => {
  test.setTimeout(90000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const app = await launchOffline({ executablePath, args: ['--user-data-dir=' + info.outputPath('profile'), ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' } })
  try {
    const page = await app.firstWindow()
    await expect(page.locator('[data-wb="frame"]')).toBeVisible()
    const images = await page.evaluate(() => {
      const c = document.createElement('canvas')
      c.width = c.height = 96
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#554299'
      ctx.fillRect(4, 4, 88, 88)
      return ['image/png','image/webp'].map(type => c.toDataURL(type).split(',')[1])
    })
    await app.evaluate((_, images) => {
      const calls: unknown[] = []
      Reflect.set(globalThis, 'migrationImageCalls', calls)
      globalThis.fetch = async (url, init) => {
        const path = new URL(String(url)).pathname
        if (path === '/v1/models') return Response.json({ data: [{ id: 'gpt-image-2' }] })
        calls.push({ path, body: JSON.parse(String(init?.body)) })
        if (path === '/routek-banana3/v1beta/models/gemini-nano-banana-3:generateContent')
          return Response.json({ candidates: [{ content: { parts: [{ inlineData: { data: images[0], mimeType: 'image/png' } }] } }] })
        if (path === '/v1/images/generations') return Response.json({ data: [{ b64_json: images[1] }] })
        throw Error('unexpected request')
      }
    }, images)
    const calls = () => app.evaluate(() => Reflect.get(globalThis, 'migrationImageCalls'))
    await page.evaluate(() => window.workbench!.connect('offline-image-1234'))
    await page.reload()
    await page.getByRole('button', { name: '图片创作', exact: true }).first().click()
    const editor = page.locator('.ats-image-creator')
    const button = (name: string) => editor.getByRole('button', { name, exact: true }).first()
    const model = editor.getByLabel('图片模型')
    await editor.getByLabel('图片提示词').fill('透明背景的紫色礼盒')
    await model.selectOption('gemini-nano-banana-3')
    await editor.getByLabel('Thinking 思考强度').selectOption('HIGH')
    await editor.getByLabel('Google 搜索').check()
    await editor.getByLabel('透明背景', { exact: true }).check()
    const layers = editor.getByLabel('图层分解')
    await layers.check()
    await editor.getByLabel('分辨率').selectOption('8K')
    await expect(layers).toBeDisabled()
    await expect(layers).not.toBeChecked()
    await editor.getByLabel('分辨率').selectOption('2K')
    await layers.check()
    await button('生成图片').click()
    expect(await calls()).toEqual([])
    await button('确认生成').click()
    await expect(editor.locator('.ic-thumb')).toHaveCount(1, { timeout: 20000 })
    expect((await calls())[0].body).toMatchObject({ generationConfig: { thinkingConfig: { thinkingLevel: 'high' } },
      tools: [{ googleSearch: {} }], transparentBackground: true, layer_decomposition: true })
    await model.selectOption('gpt-image-2.6-sunburst-1k')
    await expect(layers).toHaveCount(0)
    await editor.getByLabel('生成画质').selectOption('max')
    await editor.getByLabel('输出格式').selectOption('webp')
    await editor.getByLabel('复杂度').selectOption('high')
    await button('生成图片').click()
    await button('确认生成').click()
    await expect(editor.locator('.ic-thumb')).toHaveCount(2, { timeout: 20000 })
    expect((await calls())[1].body).toMatchObject({ quality: 'max', complexity: 'high', output_format: 'webp', output_compression: 90 })
    await editor.getByRole('button', { name: '复用参数' }).last().click()
    await expect(layers).toBeChecked()
    await expect(editor.getByLabel('Thinking 思考强度')).toHaveValue('HIGH')
    await expect(editor.getByLabel('Google 搜索')).toBeChecked()
    await page.screenshot({ path: info.outputPath('migration-image.png') })
    expect(await calls()).toHaveLength(2)
  } finally { await app.close() }
})
