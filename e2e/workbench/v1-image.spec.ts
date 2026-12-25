import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import { launchOffline } from './offline'
import { saveDownload } from './saveDownload'
import type {} from '../../src/workbench/runtime/contracts'

test('V1 image: reorder, mask, confirm, search, collect, export and restore offline', async ({}, info) => {
  test.setTimeout(90000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const app = await launchOffline({ executablePath, args: ['--user-data-dir=' + info.outputPath('profile'), ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' } })
  try {
    const page = await app.firstWindow()
    await expect(page.locator('[data-wb="frame"]')).toBeVisible()
    const images = await page.evaluate(() => ['#e0a76d', '#286c67'].map(color => {
      const c = document.createElement('canvas')
      c.width = 800
      c.height = 450
      const ctx = c.getContext('2d')!
      const gradient = ctx.createLinearGradient(0,0,800,450)
      gradient.addColorStop(0, '#f8e4b1')
      gradient.addColorStop(1, color)
      ctx.fillStyle = gradient
      ctx.fillRect(0,0,800,450)
      ctx.fillStyle = '#fff5d3'
      ctx.beginPath()
      ctx.arc(480,190,72,0,2*Math.PI)
      ctx.fill()
      ctx.fillStyle = color
      ctx.fillRect(0,260,800,190)
      return c.toDataURL()
    }))
    await app.evaluate((_, images) => {
      const requests: unknown[] = []
      Reflect.set(globalThis,'v1ImageRequests',requests)
      globalThis.fetch = async (url, init) => {
        const path = new URL(String(url)).pathname
        if (path === '/v1/models') return Response.json({data:[{id:'gpt-image-2'}]})
        const form = init?.body
        if (path !== '/v1/images/edits' || !(form instanceof FormData)) throw Error('unexpected request')
        requests.push([form.get('quality'), form.getAll('image[]').length, (form.get('mask') as Blob)?.type])
        return Response.json({data:[{b64_json:images[requests.length-1].split(',')[1]}]})
      }
    }, images)
    const calls = () => app.evaluate(() => Reflect.get(globalThis,'v1ImageRequests'))
    const button = (name: string) => page.getByRole('button', {name,exact:true}).first()
    await page.evaluate(() => window.workbench!.connect('offline-image-1234'))
    await page.reload()
    await button('图片创作').click()
    const editor = page.locator('.ats-image-creator')
    const prompt = editor.getByLabel('图片提示词')
    await prompt.fill('把太阳改成一轮明月')
    for (const [index,src] of images.entries()) {
      await prompt.evaluate((el, {src,index}) => {
        const data = new DataTransfer()
        data.items.add(new File([Uint8Array.from(atob(src.split(',')[1]), c => c.charCodeAt(0))], 'ref.png', {type:'image/png'}))
        el.dispatchEvent(index ? new ClipboardEvent('paste', {clipboardData:data,bubbles:true}) : new DragEvent('drop', {dataTransfer:data,bubbles:true}))
      }, {src,index})
      await expect(editor.getByAltText(`参考图 ${index+1}`)).toBeVisible()
    }
    await editor.locator('.ic-ref').last().dragTo(editor.locator('.ic-ref').first())
    await expect(editor.getByAltText('参考图 1')).toHaveAttribute('src',images[1])
    await editor.getByLabel('生成画质').selectOption('high')
    await editor.getByLabel('数量').selectOption('2')
    await button('局部编辑首图').click()
    const canvas = editor.locator('.ic-paint canvas')
    await expect(button('应用遮罩')).toBeEnabled()
    const box = (await canvas.boundingBox())!
    await page.mouse.move(box.x+box.width*.54,box.y+box.height*.42)
    await page.mouse.down()
    await page.mouse.move(box.x+box.width*.66,box.y+box.height*.42,{steps:10})
    await page.mouse.up()
    await page.screenshot({path:info.outputPath('v1-mask.png')})
    await button('应用遮罩').click()
    await button('生成图片').click()
    expect(await calls()).toEqual([])
    await button('确认生成').click()
    await expect(editor.getByText('已完成 · 2/2')).toBeVisible({timeout:20000})
    expect(await calls()).toEqual([['high',2,'image/png'],['high',2,'image/png']])
    await button('收藏').click()
    await button('只看收藏').click()
    await expect(editor.locator('.ic-thumb')).toHaveCount(1)
    await button('只看收藏').click()
    await editor.getByLabel('搜索图片').fill('其他主题')
    await expect(editor.getByText('没有符合条件的图片')).toBeVisible()
    await editor.getByLabel('搜索图片').fill('明月')
    for (const checkbox of await editor.getByRole('checkbox').all()) await checkbox.check()
    await editor.getByLabel('批量下载格式').selectOption('webp')
    const zip = info.outputPath('images.zip')
    await saveDownload(app,button('批量下载 (2)'),zip)
    const entries = unzipSync(await readFile(zip))
    expect(Object.keys(entries)).toEqual(['图片-1.webp','图片-2.webp'])
    expect(Buffer.from(entries['图片-1.webp']).toString('ascii',8,12)).toBe('WEBP')
    await button('归档记录').click()
    await expect(editor.locator('.ic-thumb')).toHaveCount(0)
    await page.reload()
    await expect(page.getByLabel('任务输入').filter({visible:true}).or(prompt.filter({visible:true})).first()).toBeVisible()
    if (!await prompt.isVisible()) await button('图片创作').click()
    await expect(prompt).toHaveValue('把太阳改成一轮明月')
    await expect(editor.getByLabel('生成画质')).toHaveValue('high')
    await button('已归档 (1)').click()
    await expect(editor.locator('.ic-thumb')).toHaveCount(2)
    await page.screenshot({path:info.outputPath('v1-archive.png')})
    await button('恢复记录').click()
    await button('返回当前记录').click()
    await expect(button('取消收藏')).toBeVisible()
    await expect(button('生成图片')).toBeDisabled()
    await expect(button('明确改为文生图')).toBeVisible()
    await button('复用参数').click()
    await expect(button('修改遮罩')).toBeVisible()
    await page.screenshot({path:info.outputPath('v1-image.png')})
    await button('前移参考图 2').click()
    await expect(button('修改遮罩')).toHaveCount(0)
    await button('移除参考图 2').click()
    await button('移除参考图 1').click()
    const original = await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 800
      const context = canvas.getContext('2d')!
      const pixels = context.createImageData(800,800)
      for (let i = 0; i < pixels.data.length; i++) pixels.data[i] = i % 4 === 3 ? 255 : Math.floor(Math.random()*256)
      context.putImageData(pixels,0,0)
      return canvas.toDataURL().split(',')[1]
    })
    await editor.locator('input[type=file]').setInputFiles({name:'noise.png',mimeType:'image/png',buffer:Buffer.from(original,'base64')})
    await button('压缩参考图').click()
    await expect(editor.getByText(/本次节省/)).toBeVisible()
    await expect(editor.getByAltText('参考图 1')).toHaveAttribute('src',/^data:image\/jpeg/)
    expect(await calls()).toHaveLength(2)
  } finally { await app.close() }
})
