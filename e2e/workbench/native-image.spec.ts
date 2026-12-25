import { expect, test } from '@playwright/test'
import { launchOffline } from './offline'
import { saveDownload } from './saveDownload'
import type {} from '../../src/workbench/runtime/contracts'

test('native image generation, two references, project persistence and handoffs stay in the workbench', async ({}, info) => {
  test.setTimeout(90000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const app = await launchOffline({ executablePath, args: ['--user-data-dir=' + info.outputPath('profile'), ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' } })
  try {
    const page = await app.firstWindow()
    await page.route(/^https?:/, route => route.abort())
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 1280
      canvas.height = 720
      const ctx = canvas.getContext('2d')!
      const gradient = ctx.createLinearGradient(0, 0, 900, 540)
      gradient.addColorStop(0, '#e8c88b')
      gradient.addColorStop(1, '#36605a')
      ctx.fillStyle = gradient
      ctx.fillRect(0, 0, 1280, 720)
      return canvas.toDataURL().split(',')[1]
    })
    await app.evaluate((_, png) => {
      const calls: string[] = []
      Reflect.set(globalThis, 'nativeImageCalls', calls)
      globalThis.fetch = async (url, init) => {
        const path = new URL(String(url)).pathname
        if (path === '/v1/models') return Response.json({data:[{id:'gpt-image-2'}]})
        calls.push(path)
        if (calls.length === 1) await new Promise(resolve => setTimeout(resolve, 5500))
        if (new Headers(init?.headers).get('authorization') !== 'Bearer offline-image-1234') throw Error('wrong account')
        if (path === '/v1/images/generations' && JSON.parse(String(init?.body)).model === 'gpt-image-2' ||
          path === '/v1/images/edits' && init?.body instanceof FormData && init.body.getAll('image[]').length === 2)
          return Response.json({data:[{b64_json:png}]})
        throw Error('unexpected request')
      }
    }, png)
    const calls = () => app.evaluate(() => Reflect.get(globalThis, 'nativeImageCalls'))
    const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
    await button('工作台连接').click()
    await page.getByLabel('本站 API Key', { exact: true }).fill('offline-image-1234')
    await button('验证并保存').click()
    await expect(page.getByText('网关返回 1 个模型')).toBeVisible({timeout:15000})
    await button('关闭').click()
    const open = async () => {
      await expect(page.getByLabel('任务输入')).toBeVisible()
      await button('图片创作').click()
      await expect(page.getByLabel('图片提示词')).toBeVisible()
    }
    await open()
    const editor = page.locator('.ats-image-creator')
    await editor.getByLabel('图片提示词').fill('暖色渐变背景')
    await editor.getByLabel('画面比例').selectOption('16:9')
    await button('生成图片').click()
    await expect(editor.locator('.ic-confirm')).toContainText('1234')
    expect(await calls()).toEqual([])
    await button('确认生成').click()
    const done = editor.getByText('已保存到本机库并加入项目素材')
    await expect(done).toHaveCount(1, {timeout:15000})
    await button('放大图片').click()
    await expect(page.getByAltText('生成原图')).toBeVisible()
    await button('关闭预览').click()
    await saveDownload(app, button('下载原图'), info.outputPath('result.png'))
    await button('作为参考图').click()
    await expect(editor.getByAltText('参考图 1')).toBeVisible()
    await editor.locator('input[type=file]').setInputFiles({ name: 'ref.png', mimeType: 'image/png', buffer: Buffer.from(png,'base64') })
    await expect(editor.getByAltText('参考图 2')).toBeVisible()
    await editor.getByLabel('图片提示词').fill('晨雾中的茶山')
    await button('生成图片').click()
    await button('确认生成').click()
    await expect(done).toHaveCount(2)
    await page.reload()
    await open()
    await expect(done).toHaveCount(2)
    await button('复用参数').click()
    await expect(editor.getByAltText('参考图 2')).toBeVisible()
    await editor.screenshot({ path: info.outputPath('native-image.png') })
    await button('编辑图片').click()
    await expect(button('移除照片')).toBeVisible()
    await button('← 返回工作台').click()
    await open()
    await button('图生视频').click()
    await expect(page.getByAltText('视频首帧', { exact: true })).toBeVisible()
    await expect(page.getByLabel('视频提示词')).toHaveValue('晨雾中的茶山')
    expect(await calls()).toEqual(['/v1/images/generations','/v1/images/edits'])
  } finally { await app.close() }
})
