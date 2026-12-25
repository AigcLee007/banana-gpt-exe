import { saveDownload } from './saveDownload'
import { expect, test } from '@playwright/test'
import type {} from '../../src/workbench/runtime/contracts'
import { launchOffline } from './offline'

// Two locally encoded blue VP9 frames, also used in the classic H3 recovery test.
const clip = 'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAINEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEnTbuMU6uEHFO7a1OsggH37AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjEuMS4xMDBXQYxMYXZmNjEuMS4xMDBEiYhAj0AAAAAAABZUrmvMrgEAAAAAAABD14EBc8WIeK1kIxhQlnycgQAitZyDdW5kiIEAhoVWX1ZQOYOBASPjg4QdzWUA4JSwgUC6gTCagQJVsIhVt4ECVbiBAhJUw2f+c3OfY8CAZ8iZRaOHRU5DT0RFUkSHjExhdmY2MS4xLjEwMHNz2WPAi2PFiHitZCMYUJZ8Z8ikRaOHRU5DT0RFUkSHl0xhdmM2MS4zLjEwMCBsaWJ2cHgtdnA5Z8ihRaOIRFVSQVRJT05Eh5MwMDowMDowMS4wMDAwMDAwMDAAH0O2dcjngQCjroEAAICCSYNCAAPwAvYAOCQcGEoAADBgAAATv//7/TgAEf////qx1n////5BiACjk4EB9ACGAECSnABQAAADIAAAVHAcU7trkbuPs4EAt4r3gQHxggGq8IED'

test('native H3 confirms one image submission, resumes after restart, plays, downloads and binds the output', async ({}, info) => {
  test.setTimeout(90000)
  const profile = info.outputPath('native-video-profile')
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  for (const restart of [false, true]) {
    const app = await launchOffline({
      executablePath,
      args: ['--user-data-dir=' + profile, ...(executablePath ? [] : ['.'])],
      env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
    })
    try {
      await app.firstWindow()
      await app.evaluate((_, { restart, clip }) => {
        const calls: string[] = []
        Reflect.set(globalThis, 'nativeVideoCalls', calls)
        globalThis.fetch = async (url, init) => {
          const path = new URL(String(url)).pathname
          calls.push(init?.method + ' ' + path)
          if (new Headers(init?.headers).get('Authorization') !== 'Bearer offline-video-1234') throw Error('wrong account')
          if (path === '/v1/models') return Response.json({ data: [{ id: 'MiniMax-H3' }] })
          if (path === '/v1/videos' && init?.method === 'POST' && !restart) {
            const { prompt, seconds, metadata } = JSON.parse(String(init.body))
            if (prompt !== '晨雾流动' || seconds !== 6 || metadata.ratio !== '16:9' || metadata.content[1].role !== 'first_frame') throw Error('unexpected plan')
            return Response.json({ id: 'native-job', status: 'queued' })
          }
          if (path === '/v1/videos/native-job') return Response.json({ id: 'native-job', status: restart ? 'completed' : 'in_progress', progress: 41 })
          if (path === '/v1/videos/native-job/content' && restart) return new Response(Buffer.from(clip, 'base64'))
          throw Error('unexpected request')
        }
      }, { restart, clip })
      const page = await app.firstWindow()
      await page.route(/^https?:/, route => route.abort())
      const calls = () => app.evaluate(() => Reflect.get(globalThis, 'nativeVideoCalls') as string[])
      const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
      if (!restart) {
        await button('工作台连接').click()
        await page.getByLabel('本站 API Key', { exact: true }).fill('offline-video-1234')
        await button('验证并保存').click()
        await expect(page.getByText('网关返回 1 个模型')).toBeVisible({ timeout: 15000 })
        await button('关闭').click()
      }
      await expect(page.getByLabel('任务输入')).toBeVisible()
      await button('视频创作').click()
      const editor = page.locator('.av-creator')
      await expect(editor).toBeVisible()
      if (!restart) {
        await editor.getByLabel('视频提示词').fill('晨雾流动')
        const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
        await editor.getByLabel('上传首帧').setInputFiles({ name: 'start.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
        await editor.getByLabel('时长').selectOption('6')
        await editor.getByLabel('画面比例').selectOption('16:9')
        await editor.getByRole('button', { name: /生成视频 · 预计/ }).click()
        await expect(editor.getByLabel('确认视频费用')).toContainText('1234')
        expect((await calls()).filter(c => c.startsWith('POST'))).toEqual([])
        await button('确认扣费并生成').click()
        await expect(editor.getByText(/生成中 41%/)).toBeVisible()
        expect((await calls()).filter(c => c.startsWith('POST'))).toEqual(['POST /v1/videos'])
      } else {
        const video = editor.locator('video')
        await expect(button('已加入项目素材 · 查看')).toBeVisible({ timeout: 20000 })
        await expect(video).toBeVisible()
        await video.evaluate(async (v: HTMLVideoElement) => { v.muted = true; await v.play() })
        await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0)
        await saveDownload(app, editor.getByText('下载视频'), info.outputPath('result.webm'))
        await page.screenshot({ path: info.outputPath('native-video.png') })
        await button('已加入项目素材 · 查看').click()
        await button('预览视频').click()
        await expect(button('移出项目')).toBeVisible()
        expect((await calls()).filter(c => c.startsWith('POST'))).toEqual([])
        expect((await calls()).filter(c => c.endsWith('/content'))).toHaveLength(1)
      }
    } finally { await app.close() }
  }
})

test('H3 text and first/last frames support pausing, checking and resuming without repost', async ({},info) => {
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const app = await launchOffline({executablePath,args:['--user-data-dir='+info.outputPath('profile'),...(executablePath?[]:['.'])],
    env:{...process.env,VITE_DEV_SERVER_URL:'',AITTCO_WORKBENCH:'1'}})
  try {
    const page = await app.firstWindow()
    await app.evaluate(()=>{
      const roles:string[][] = []
      Reflect.set(globalThis,'roles',roles)
      globalThis.fetch = async (url,init)=>{
        const path = new URL(String(url)).pathname
        if (path === '/v1/models') return Response.json({data:[{id:'MiniMax-H3'}]})
        if (path === '/v1/videos' && init?.method === 'POST') {
          const { metadata } = JSON.parse(String(init.body))
          roles.push(metadata.content?.slice(1).map((item:{role:string})=>item.role) ?? [])
          return Response.json({id:'film-'+roles.length,status:'queued'})
        }
        if (path.startsWith('/v1/videos/film-')) return Response.json({id:path.split('/').pop(),status:'in_progress',progress:35})
        throw Error('offline')
      }
    })
    await expect(page.locator('[data-wb="frame"]')).toBeVisible()
    await page.evaluate(()=>window.workbench!.connect('offline-video-1234'))
    await page.reload()
    const button = (name:string)=>page.getByRole('button',{name,exact:true}).first()
    await expect(button('添加附件')).toBeVisible()
    await button('视频创作').click()
    const editor = page.locator('.av-creator')
    const prompt = editor.getByLabel('视频提示词')
    const generate = editor.getByRole('button',{name:/生成视频 · 预计/})
    await prompt.fill('sk-sensitive1234')
    await generate.click()
    await expect(editor.getByRole('alert')).toContainText('疑似密钥')
    await prompt.fill('海浪轻轻拍岸')
    await generate.click()
    await button('确认扣费并生成').click()
    await expect(editor.getByText('生成中 35%')).toBeVisible()
    await button('暂停查询（服务端继续生成）').click()
    await button('恢复查询').click()
    await button('查询进度').click()
    const png = await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1])
    for (const field of ['上传首帧','上传尾帧']) await editor.getByLabel(field).setInputFiles({name:field+'.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
    await prompt.fill('日落')
    await generate.click()
    await button('确认扣费并生成').click()
    await expect(editor.getByText('生成中 35%')).toHaveCount(2,{timeout:15000})
    expect(await app.evaluate(()=>Reflect.get(globalThis,'roles'))).toEqual([[],['first_frame','last_frame']])
  } finally {await app.close()}
})
