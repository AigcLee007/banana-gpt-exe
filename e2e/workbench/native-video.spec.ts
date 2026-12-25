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
        const download = page.waitForEvent('download')
        await editor.getByText('下载视频').click()
        await (await download).saveAs(info.outputPath('result.webm'))
        await editor.screenshot({ path: info.outputPath('native-video.png') })
        await button('已加入项目素材 · 查看').click()
        await button('预览视频').click()
        await expect(button('移出项目')).toBeVisible()
        expect((await calls()).filter(c => c.startsWith('POST'))).toEqual([])
        expect((await calls()).filter(c => c.endsWith('/content'))).toHaveLength(1)
      }
    } finally { await app.close() }
  }
})
