import { expect, test } from '@playwright/test'
import type {} from '../../src/workbench/runtime/contracts'
import { launchOffline } from './offline'
import { clip } from './videoClip'

test('V1 H3 quotes only selected references, restores safely and reuses a local frame', async ({}, info) => {
  test.setTimeout(90000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const app = await launchOffline({ executablePath,
    args: ['--user-data-dir=' + info.outputPath('video-profile'), ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
  })
  try {
    const page = await app.firstWindow()
    await app.evaluate((_, data) => {
      const posts: string[][] = []
      Reflect.set(globalThis, 'referencePosts', posts)
      globalThis.fetch = async (url, init) => {
        const endpoint = new URL(String(url))
        if (endpoint.origin !== 'https://vip.aittco.com' || new Headers(init?.headers).get('Authorization') !== 'Bearer offline-video-1234') throw Error('unexpected account')
        if (endpoint.pathname === '/v1/models') return Response.json({ data: [{ id: 'MiniMax-H3' }] })
        if (endpoint.pathname === '/v1/videos' && init?.method === 'POST') {
          if (!(init.body instanceof FormData)) throw Error('expected multipart')
          posts.push(Array.from(init.body.keys()))
          return Response.json({ id: 'v1-film', status: 'queued' })
        }
        if (endpoint.pathname === '/v1/videos/v1-film') return Response.json({ id: 'v1-film', status: 'completed' })
        if (endpoint.pathname === '/v1/videos/v1-film/content') return new Response(Buffer.from(data, 'base64'))
        throw Error('offline')
      }
    }, clip)
    const posts = () => app.evaluate(() => Reflect.get(globalThis, 'referencePosts'))
    const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
    await expect(page.locator('[data-wb="frame"]')).toBeVisible()
    await page.evaluate(() => window.workbench!.connect('offline-video-1234'))
    await page.reload()
    await expect(button('添加附件')).toBeVisible()
    await button('视频创作').click()
    const editor = page.locator('.av-creator')
    const prompt = editor.getByLabel('视频提示词')
    const generate = editor.getByRole('button', { name: /生成视频 · 预计/ })
    const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
    const image = { name: 'water.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }
    await prompt.fill('水面泛起微光')
    await editor.getByLabel('上传首帧').setInputFiles(image)
    await editor.getByLabel('时长').selectOption('6')
    await button('多参考').click()
    await expect(generate).toBeDisabled()
    const input = editor.getByLabel('添加参考素材')
    await input.setInputFiles(Array(10).fill(image))
    await expect(editor.getByRole('alert')).toContainText('最多可添加')
    await input.setInputFiles([image, { name: 'test.webm', mimeType: 'video/webm', buffer: Buffer.from(clip, 'base64') }])
    await button('前移参考素材 2').click()
    await expect(editor.locator('.av-references .av-row').first()).toContainText('test.webm')
    await button('前移参考素材 2').click()
    await expect(generate).toContainText('16.25 积分')
    await button('文字 / 首尾帧').click()
    await expect(generate).toContainText('15 积分')
    await button('多参考').click()
    await generate.click()
    await expect(editor.getByLabel('确认视频费用')).toContainText('2 份参考素材')
    expect(await posts()).toEqual([])
    await button('确认扣费并生成').click()
    await expect(button('已加入项目素材 · 查看')).toBeVisible({ timeout: 20000 })
    expect(await posts()).toEqual([['model', 'prompt', 'seconds', 'metadata', 'reference_image', 'reference_video']])
    await button('收藏').click()
    await button('只看收藏').click()
    await editor.getByLabel('搜索项目视频').fill('另一个镜头')
    await expect(editor.locator('article')).toHaveCount(0)
    await editor.getByLabel('搜索项目视频').fill('v1-film')
    await expect(editor.locator('article')).toHaveCount(1)
    await page.screenshot({ path: info.outputPath('v1-video.png') })
    await prompt.fill('未确认的后续镜头')
    await generate.click()
    await expect(button('确认扣费并生成')).toBeVisible()
    await page.reload()
    await expect(prompt.or(button('视频创作')).first()).toBeVisible()
    if (!await prompt.isVisible()) await button('视频创作').click()
    await expect(prompt).toHaveValue('未确认的后续镜头')
    await expect(editor.getByLabel('时长')).toHaveValue('6')
    await expect(button('确认扣费并生成')).toHaveCount(0)
    await expect(generate).toBeDisabled()
    await expect(button('取消收藏')).toBeVisible()
    await button('复用参数').click()
    await button('前移参考素材 2').click()
    await expect(editor.locator('.av-references .av-row').first()).toContainText('test.webm')
    await button('前移参考素材 2').click()
    await expect(generate).toContainText('16.25 积分')
    await editor.locator('video').evaluate(async (video: HTMLVideoElement) => { video.muted = true; await video.play() })
    await button('截当前帧作首帧').click()
    await expect(editor.getByAltText('视频首帧')).toBeVisible()
    await expect(generate).toContainText('15 积分')
    expect(await posts()).toHaveLength(1)
  } finally { await app.close() }
})
