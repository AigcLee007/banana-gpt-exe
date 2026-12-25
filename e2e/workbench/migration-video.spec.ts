import { expect, test } from '@playwright/test'
import type {} from '../../src/workbench/runtime/contracts'
import { launchOffline } from './offline'
import { clip } from './videoClip'

test('native Grok, Omni and SD Media use selected account, control uploads and save each result', async ({}, info) => {
  test.setTimeout(90000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const app = await launchOffline({ executablePath,
    args: ['--user-data-dir=' + info.outputPath('migration-video'), ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
  })
  try {
    const page = await app.firstWindow()
    await app.evaluate((_, data) => {
      const posts: string[] = []
      Reflect.set(globalThis, 'migrationVideos', posts)
      globalThis.fetch = async (url, init) => {
        const endpoint = new URL(String(url))
        if (endpoint.origin !== 'https://vip.aittco.com' || new Headers(init?.headers).get('Authorization') !== 'Bearer offline-video-1234') throw Error('unexpected account')
        if (endpoint.pathname === '/v1/models') return Response.json({ data: [{ id: 'MiniMax-H3' }] })
        if (endpoint.pathname === '/v1/videos' && init?.method === 'POST') {
          const body = init.body instanceof FormData ? Object.fromEntries(init.body) : JSON.parse(String(init.body))
          if (body.model.startsWith('grok') && !body.input_reference) throw Error('missing image')
          if (body.model.startsWith('gemini') && body.images?.length !== 2) throw Error('missing references')
          if (body.model.startsWith('sd') && (body.media || body.images)) throw Error('unexpected public upload')
          posts.push(body.model)
          return Response.json({data:{task_id:'movie-' + posts.length, status:'queued'}})
        }
        if (/^\/v1\/videos\/movie-\d+$/.test(endpoint.pathname)) return Response.json({data:{ task_id:endpoint.pathname.split('/').pop(), status:'SUCCEEDED' }})
        if (endpoint.pathname.endsWith('/content')) return new Response(Buffer.from(data, 'base64'))
        throw Error('offline')
      }
    }, clip)
    const posts = () => app.evaluate(() => Reflect.get(globalThis, 'migrationVideos'))
    const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
    await expect(page.locator('[data-wb="frame"]')).toBeVisible()
    await page.evaluate(() => window.workbench!.connect('offline-video-1234'))
    await page.reload()
    await expect(button('添加附件')).toBeVisible()
    await button('视频创作').click()
    const editor = page.locator('.av-creator')
    const model = editor.getByLabel('视频模型')
    const generate = editor.getByRole('button', { name: /生成视频 · 预计/ })
    const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
    const image = { name: 'water.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }
    await editor.getByLabel('视频提示词').fill('镜头掠过水面')
    const choices = ['grok-imagine-video-1.5','gemini-omni-flash-10s','sd2-933-3','sd2-933-全','sd2.5-10-全']
    await expect(model.locator('option')).toHaveCount(6)
    for (const [i, choice] of choices.entries()) {
      await model.selectOption(choice)
      if (i === 0) {
        await editor.getByLabel('上传首帧').setInputFiles(image)
        await expect(button('多参考')).toHaveCount(0)
      }
      if (i === 1) {
        await button('移除首帧').click()
        await button('多参考').click()
        await editor.getByLabel('添加参考素材').setInputFiles([image, image])
        await expect(editor.locator('.av-references .av-row')).toHaveCount(2)
      }
      if (i === 2) {
        await editor.getByLabel('上传首帧').setInputFiles(image)
        await generate.click()
        await expect(button('确认扣费并生成')).toBeDisabled()
        await editor.getByRole('checkbox', { name: /同意将本次/ }).check()
        await expect(button('确认扣费并生成')).toBeEnabled()
        await button('返回修改').click()
        await button('移除首帧').click()
      }
      await generate.click()
      await expect(editor.getByLabel('确认视频费用')).toContainText(i === 0 ? 'Grok' : choice)
      expect(await posts()).toEqual(choices.slice(0,i))
      await button('确认扣费并生成').click()
      await expect(editor.getByRole('button', {name: '已加入项目素材 · 查看'})).toHaveCount(i + 1, { timeout: 15000 })
    }
    expect(await posts()).toEqual(choices)
    await editor.getByRole('button',{name:'复用参数'}).last().click()
    await expect(model).toHaveValue(choices[0])
    await expect(editor.getByAltText('视频首帧')).toBeVisible()
    await page.screenshot({path:info.outputPath('migration-video.png')})
  } finally { await app.close() }
})
