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
    await page.screenshot({ path: info.outputPath('native-image.png') })
    await button('编辑图片').click()
    await expect(button('移除照片')).toBeVisible()
    await button('← 返回工作台').click()
    await open()
    await button('图生视频').click()
    await expect(page.getByAltText('视频首帧', { exact: true })).toBeVisible()
    await expect(page.getByLabel('视频提示词')).toHaveValue('晨雾中的茶山')
    await button('← 返回工作台').click()
    await button('素材库').click()
    await button('查看原图').click()
    await button('用作参考图').click()
    await expect(editor.getByAltText('参考图 1')).toBeVisible()
    await editor.getByText('素材库').click()
    await button('查看原图').click()
    await button('用作视频首帧').click()
    await expect(page.getByAltText('视频首帧', {exact:true})).toBeVisible()
    expect(await calls()).toEqual(['/v1/images/generations','/v1/images/edits'])
  } finally { await app.close() }
})

test('Gemini and Banana keep successes, require retry confirmation, allow cancel and isolate project originals', async ({}, info) => {
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const app = await launchOffline({ executablePath, args: ['--user-data-dir=' + info.outputPath('profile'), ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' } })
  try {
    await app.firstWindow()
    await app.evaluate(() => {
      const posts:string[] = []
      Reflect.set(globalThis,'posts',posts)
      globalThis.fetch = async (url,init) => {
        const path = new URL(String(url)).pathname
        if (path === '/v1/models') return Response.json({data:[{id:'gemini-3-pro-image-preview'},{id:'nano-banana-pro-better'}]})
        if (init?.method !== 'POST') throw Error('unexpected')
        posts.push(path)
        const data = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
        if (posts.length === 2) return new Response(null,{status:429})
        if (posts.length === 4) return new Promise<Response>((_,reject) => init.signal!.addEventListener('abort',()=>reject(Error('cancelled'))))
        if (path.includes('gemini-3-pro-image-preview:generateContent')) return Response.json({candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data}}]}}]})
        if (path === '/v1/images/generations' && JSON.parse(String(init.body)).model === 'nano-banana-pro-better') return Response.json({data:[{b64_json:data}]})
        throw Error('unexpected model')
      }
    })
    const page = await app.firstWindow()
    await page.route(/^https?:/,route=>route.abort())
    await expect(page.locator('[data-wb="frame"]')).toBeVisible()
    await page.evaluate(()=>window.workbench!.connect('offline-image-1234'))
    await page.reload()
    const button = (name:string) => page.getByRole('button',{name,exact:true}).first()
    const count = () => app.evaluate(()=>Reflect.get(globalThis,'posts').length)
    await expect(button('添加附件')).toBeVisible()
    await button('图片创作').click()
    const editor = page.locator('.ats-image-creator')
    const model = editor.getByLabel('图片模型')
    await model.selectOption('gemini-3-pro-image-preview')
    await editor.getByLabel('数量').selectOption('2')
    await editor.getByLabel('图片提示词').fill('灯塔')
    const submit = async () => { await button('生成图片').click(); await button('确认生成').click() }
    await submit()
    await expect(editor.getByText('生成失败 · 1/2')).toBeVisible()
    await expect(button('放大图片')).toBeVisible()
    await button('重试').click()
    await expect(editor.getByLabel('数量')).toHaveValue('1')
    expect(await count()).toBe(2)
    await model.selectOption('nano-banana-pro-better')
    await submit()
    await expect(editor.getByText('已完成 · 1/1')).toBeVisible()
    await submit()
    await expect.poll(count).toBe(4)
    await button('← 返回工作台').click()
    await page.getByLabel('任务输入').fill('不要替换生成中任务')
    await button('更多选项').click()
    await button('草稿转图片').click()
    await expect(editor.getByLabel('图片提示词')).toHaveValue('灯塔')
    await button('取消生成').click()
    await expect(editor.getByText('已取消 · 0/1')).toBeVisible()
    await button('← 返回工作台').click()
    const id = await page.evaluate(()=>{
      const key = Object.keys(localStorage).find(k=>k.startsWith('atstudio.image.history.v1:'))!
      return JSON.parse(localStorage[key])[1].outputs[0]
    })
    await button('新建项目').click()
    await page.getByLabel('项目名称').fill('隔离检查')
    await button('创建').click()
    await expect(page.getByLabel('任务输入')).toHaveValue('')
    await button('图片创作').click()
    await expect(editor.getByText('在这里预览生成结果')).toBeVisible()
    expect(await page.evaluate(id=>window.workbench!.previewLocalAsset('images',id),id)).toBeNull()
    expect(await count()).toBe(4)
  } finally { await app.close() }
})
