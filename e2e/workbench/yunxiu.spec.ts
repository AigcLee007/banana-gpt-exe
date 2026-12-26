import { join } from 'node:path'
import { mkdir, writeFile, readFile, unlink } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { launchOffline } from './offline'
import { saveDownload } from './saveDownload'
import { unzipSync, strFromU8 } from 'fflate'
// Five seconds of the local VP9 test clip, remuxed without re-encoding.
const clip =
  'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAANvEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggErTbuMU6uEHFO7a1OsggMQ7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjEuMS4xMDBXQYxMYXZmNjEuMS4xMDBEiYhAs4gAAAAAABZUrmvQrgEAAAAAAABH14EBc8WI1M0/Q2Z+Q8+cgQAitZyDdW5kiIEAhoVWX1ZQOYOBASPjg4QdzWUA4JiwgUC6gTCagQJVsIxVuYEBVbeBAlW4gQISVMNn/nNzn2PAgGfImUWjh0VOQ09ERVJEh4xMYXZmNjEuMS4xMDBzc9ljwItjxYjUzT9DZn5Dz2fIpEWjh0VOQ09ERVJEh5dMYXZjNjEuMy4xMDAgbGlidnB4LXZwOWfIoUWjiERVUkFUSU9ORIeTMDA6MDA6MDUuMDAwMDAwMDAwAB9DtnVBXOeBAKOugQAAgIJJg0IAA/AC9gA4JBwYSgAAMGAAABO///v9OAAR////+rHWf////kGIAKOTgQH0AIYAQJKcAFAAAAMgAABUcKOugQPogIJJg0IAA/AC9gA4JBwYSgAAMGAAABO///v9OAAR////+rHWf////kGIAKOTgQXcAIYAQJKcAFAAAAMgAABUcKOugQfQgIJJg0IAA/AC9gA4JBwYSgAAMGAAABO///v9OAAR////+rHWf////kGIAKOTgQnEAIYAQJKcAFAAAAMgAABUcKOugQu4gIJJg0IAA/AC9gA4JBwYSgAAMGAAABO///v9OAAR////+rHWf////kGIAKOTgQ2sAIYAQJKcAFAAAAMgAABUcKOugQ+ggIJJg0IAA/AC9gA4JBwYSgAAMGAAABO///v9OAAR////+rHWf////kGIAKOTgRGUAIYAQJKcAFAAAAMgAABUcBxTu2vau4+zgQC3iveBAfGCAa7wgQO7kLOCA+i3iveBAfGCAa7wgUi7kLOCB9C3iveBAfGCAa7wgY27kLOCC7i3iveBAfGCAa7wgdK7kbOCD6C3i/eBAfGCAa7wggEX'
import type {} from '../../src/workbench/runtime/contracts'

test('Yunxiu homepage with approved stills, five second clip, browser checks, ZIP and cold restart', async ({}, info) => {
  test.setTimeout(200000)
  const root = join(info.project.outputDir, 'spring')
  await mkdir(root, { recursive: true })
  await writeFile(
    join(root, 'homepage.test.cjs'),
    `const html=require('node:fs').readFileSync('index.html','utf8')
  for(const text of ['茶山初醒','hero.','product.','film.'])require('node:assert').ok(html.includes(text))`,
  )
  const report = {
    generatedKinds: [] as string[],
    createRequests: 0,
    createRequestsAfterRestart: -1,
    readableAssets: 0,
    videoDuration: 0,
    desktopVerified: false,
    mobileVerified: false,
    testsPassed: false,
    publishRequests: 0,
  }

  const profile = info.outputPath('flow')
  for (const restart of [false, true]) {
    const app = await launchOffline({
      executablePath: process.env.WORKBENCH_PACKED_EXE,
      args: ['--user-data-dir=' + profile, ...(process.env.WORKBENCH_PACKED_EXE ? [] : ['.'])],
      env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
    })
    try {
      const page = await app.firstWindow()
      page.setDefaultTimeout(10000)

      const posters = await page.evaluate(() =>
        ['#377866', '#225075'].map((color, i) => {
          const c = document.createElement('canvas')
          c.width = 720
          c.height = 480
          const ctx = c.getContext('2d')!
          ctx.fillStyle = color
          ctx.fillRect(0, 0, 720, 480)
          ctx.fillStyle = 'white'
          ctx.font = '48px sans-serif'
          ctx.fillText(i ? '云岫茶社 · 产品图' : '春茶上新 · 主视觉', 50, 220)
          return c.toDataURL().split(',')[1]
        }),
      )
      await app.evaluate(
        (_, { posters, clip, restart }) => {
          const posts: string[] = []
          Reflect.set(globalThis, 'posts', posts)
          globalThis.fetch = async (url, init) => {
            const path = new URL(String(url)).pathname
            if (path === '/v1/models')
              return Response.json({
                data: ['gpt-6-astra', 'gpt-image-2', 'MiniMax-H3'].map((id) => ({ id })),
              })
            if (path === '/v1/responses' && !restart) {
              if (!String(init?.body).includes('云岫茶社')) throw Error()
              posts.push(path)
              return Response.json({
                output: [
                  {
                    type: 'message',
                    role: 'assistant',
                    content: [
                      {
                        type: 'output_text',
                        text: '<header>云岫茶社</header><main><hero/><h1>茶山初醒</h1><p>春风送来第一杯新茶。</p><section><product/><h2>早春新芽</h2><p>一叶一芽，慢慢舒展。</p></section><h2>春日茶园</h2><film/></main>',
                      },
                    ],
                  },
                ],
              })
            }
            if (init?.method === 'POST') posts.push(path)
            if (restart) throw Error('unexpected after restart')
            if (path === '/v1/images/generations')
              return Response.json({ data: [{ b64_json: posters[posts.length - 1] }] })
            if (path === '/v1/videos') {
              const body = JSON.parse(String(init?.body))
              if (
                body.seconds !== 5 ||
                body.metadata.content[1].image_url.url !== 'data:image/png;base64,' + posters[0]
              )
                throw Error('wrong poster')
              return Response.json({ id: 'flow-clip', status: 'queued' })
            }
            if (path === '/v1/videos/flow-clip')
              return Response.json({ id: 'flow-clip', status: 'completed' })
            if (path === '/v1/videos/flow-clip/content') return new Response(Buffer.from(clip, 'base64'))
            throw Error('unexpected')
          }
        },
        { posters, clip, restart },
      )
      const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
      const plan = page.getByRole('button', { name: /^创作计划/ })
      const posts = () => app.evaluate(() => Reflect.get(globalThis, 'posts'))
      await expect(page.locator('[data-wb="frame"]')).toBeVisible()
      if (!restart) {
        await page.evaluate(() => window.workbench!.connect('offline-creator-1234'))
        await page.reload()
        await app.evaluate(({ dialog }, root) => {
          dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] })
        }, root)
        await button('选择项目文件夹').click()
        await expect(page.locator('.ats-folder-link')).toContainText('spring')
        await page.locator('[data-wb="model"]').click()
        await button('GPT-6 Astra').click()
        await page
          .getByLabel('任务输入')
          .fill(
            '帮我为云岫茶社做一个春茶上新官网。生成主视觉、产品图和一段 5 秒的宣传视频，接入首页后用浏览器检查一下效果。',
          )
        await plan.click()
        await button('本机拆分').click()
        for (const i of [0, 1]) {
          await page.getByRole('button', { name: '核对图片参数' }).nth(i).click()
          await button('生成图片').click()
          expect(await posts()).toHaveLength(i)
          await button('确认生成').click()
          await expect(page.getByText('已保存到本机库并加入项目素材').first()).toBeVisible({ timeout: 15000 })
          await plan.click()
          await expect(page.getByAltText('计划产出')).toHaveCount(i + 1)
        }
        await button('选择第 1 张').click()
        await button('核对视频参数').click()
        await expect(page.getByLabel('时长')).toHaveValue('5')
        await page.getByRole('button', { name: /生成视频 · 预计/ }).click()
        expect(await posts()).toHaveLength(2)
        await button('确认扣费并生成').click()
        await expect(button('已加入项目素材 · 查看')).toBeVisible({ timeout: 18000 })
      }
      await plan.click()
      if (!restart) {
        await button('让模型编写首页').click()
        expect(await posts()).toHaveLength(3)
        await button('确认编写首页').click()
      }
      await expect(page.getByLabel('首页代码')).toHaveValue(/茶山初醒/)
      await button('接入素材并检查双视口').click()
      await expect(page.locator('.wb-site [role=status]').filter({ hasText: '通过' })).toHaveCount(2, {
        timeout: 20000,
      })
      if (!restart) {
        for (const width of [1280, 390]) {
          if (width === 390) await button('手机 390px').click()
          const frame = page.frameLocator('.wb-site iframe[width="' + width + '"]')
          report.videoDuration = await frame.locator('video').evaluate((v: HTMLVideoElement) => v.duration)
          const verified = await frame
            .locator('html')
            .evaluate(
              (el, w) => el.ownerDocument.defaultView!.innerWidth === w && el.scrollWidth <= el.clientWidth,
              width,
            )
          if (width === 390) report.mobileVerified = verified
          else report.desktopVerified = verified
          await page
            .locator('.wb-site iframe[width="' + width + '"]')
            .screenshot({ path: info.outputPath(width + '.png') })
        }
        const path = info.outputPath('homepage.zip')
        await saveDownload(app, button('导出首页与素材 ZIP'), path)
        const files = unzipSync(await readFile(path))
        const html = strFromU8(files['index.html'])
        expect(html).toContain('云岫茶社')
        for (const [i, key] of ['hero', 'product', 'film'].entries()) {
          const name = Object.keys(files).find((n) => n.startsWith(key + '.'))!
          expect(html).toContain('src="' + name + '"')
          expect(Buffer.from(files[name]).toString('base64')).toBe([...posters, clip][i])
          report.readableAssets++
        }
        await app.evaluate(({ dialog }) => {
          let attempt = 0
          dialog.showMessageBox = async (_window, options) => {
            if (
              options?.buttons?.join() !== '取消,确认新建四个文件' ||
              options.defaultId !== 0 ||
              !options.detail?.includes('film.webm')
            )
              throw Error('unapproved')
            return { response: attempt++ === 0 ? 0 : 1, checkboxChecked: false }
          }
        })
        const write = button('将首页和三份素材写入项目')
        await write.click()
        await expect(page.getByText('已取消，没有写入。')).toBeVisible({ timeout: 20000 })
        await expect(readFile(join(root, 'index.html'))).rejects.toMatchObject({ code: 'ENOENT' })
        await writeFile(join(root, 'film.webm'), 'existing')
        await write.click()
        await expect(page.locator('.wb-site strong[role=status]')).toContainText(
          /变化|冲突|同名|写入结果|核对/,
          { timeout: 20000 },
        )
        expect(await readFile(join(root, 'film.webm'), 'utf8')).toBe('existing')
        await expect(readFile(join(root, 'hero.png'))).rejects.toMatchObject({ code: 'ENOENT' })
        await unlink(join(root, 'film.webm'))
        await write.click()
        await expect(page.getByText(/已新建首页和三份素材/)).toBeVisible({ timeout: 30000 })
        for (const name of ['index.html', 'hero.png', 'product.png', 'film.webm']) {
          expect(await readFile(join(root, name))).toEqual(Buffer.from(files[name]))
        }
        await button('关闭计划').click()
        await button('工作台').click()
        await page.getByRole('tab', { name: /^终端/ }).click()
        await button('确认命令').click()
        await button('允许本次').click()
        await expect(page.locator('.ats-code-command summary').first()).toContainText('退出码 0', {
          timeout: 25000,
        })
        report.testsPassed = true
        report.generatedKinds = (await posts())
          .filter((p: string) => p !== '/v1/responses')
          .map((p: string) => (p === '/v1/videos' ? 'video' : 'image'))
        report.createRequests = report.generatedKinds.length
      } else report.createRequestsAfterRestart = (await posts()).length
      report.publishRequests += (await posts()).filter(
        (p: string) => !['/v1/videos', '/v1/images/generations', '/v1/responses'].includes(p),
      ).length
      expect(await posts()).toEqual(
        restart ? [] : ['/v1/images/generations', '/v1/images/generations', '/v1/videos', '/v1/responses'],
      )
    } catch (err) {
      const win = await app.firstWindow()
      console.log(await win.locator('.wb-site').allInnerTexts())
      for (const frame of win.frames().slice(1))
        console.log(
          await frame.evaluate(() => {
            const v = document.querySelector('video')
            return [
              innerWidth,
              document.documentElement.clientWidth,
              document.documentElement.scrollWidth,
              v?.duration,
              v?.videoWidth,
              v?.error?.message,
              ...Array.from(document.images, (img) => img.naturalWidth),
            ]
          }),
        )
      await win.screenshot({ path: info.outputPath('failure.png') })
      throw err
    } finally {
      await app.close()
    }
  }
  await writeFile(join(info.project.outputDir, 'report.json'), JSON.stringify(report, null, 2))
})
