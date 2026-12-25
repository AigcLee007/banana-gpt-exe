import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { launchOffline } from './offline'
import { saveDownload } from './saveDownload'
import { clip } from './videoClip'
import type {} from '../../src/workbench/runtime/contracts'

test('three distinct local posters, approved selection, exact first frame, download and cold restart', async ({}, info) => {
  test.setTimeout(100000)
  const profile = info.outputPath('flow')
  for (const restart of [false, true]) {
    const app = await launchOffline({
      args: ['--user-data-dir=' + profile, '.'],
      env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
    })
    try {
      const page = await app.firstWindow()
      const posters = await page.evaluate(() =>
        ['#377866', '#225075', '#905033'].map((color, i) => {
          const c = document.createElement('canvas')
          c.width = 720
          c.height = 480
          const g = c.getContext('2d')!
          g.fillStyle = color
          g.fillRect(0, 0, 720, 480)
          g.fillStyle = '#ffdfab'
          g.beginPath()
          g.arc(500 - i * 60, 130, 76, 0, 2 * Math.PI)
          g.fill()
          g.fillStyle = '#ffffff24'
          g.beginPath()
          g.moveTo(0, 400)
          g.lineTo(350, 150)
          g.lineTo(720, 390)
          g.lineTo(720, 480)
          g.lineTo(0, 480)
          g.fill()
          g.fillStyle = 'white'
          g.font = 'bold 54px sans-serif'
          g.fillText('春山新茶', 45, 125)
          g.font = '24px sans-serif'
          g.fillText('本机验收图  0' + (i + 1), 45, 414)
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
              return Response.json({ data: ['gpt-image-2', 'MiniMax-H3'].map((id) => ({ id })) })
            if (init?.method === 'POST') posts.push(path)
            if (restart) throw Error('unexpected after restart')
            if (path === '/v1/images/generations')
              return Response.json({ data: [{ b64_json: posters[posts.length - 1] }] })
            if (path === '/v1/videos') {
              const body = JSON.parse(String(init?.body))
              if (
                body.seconds !== 6 ||
                body.metadata.content[1].image_url.url !== 'data:image/png;base64,' + posters[1]
              )
                throw Error('wrong poster')
              return Response.json({ id: 'flow-clip', status: 'queued' })
            }
            if (path === '/v1/videos/flow-clip') return Response.json({ id: 'flow-clip', status: 'completed' })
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
        await page.getByLabel('任务输入').fill('制作三张春山新茶海报，再做6秒视频，镜头缓慢推进')
        await plan.click()
        await button('本机拆分').click()
        await expect(page.getByLabel('步骤 1 数量')).toHaveValue('3')
        await expect(page.getByText(/默认 GPT Image 2.*估算 [0-9.]+ 积分/)).toBeVisible()
        await button('暂停计划').click()
        await expect(button('核对图片参数')).toBeDisabled()
        await button('继续计划').click()
        await button('核对图片参数').click()
        await button('生成图片').click()
        expect(await posts()).toEqual([])
        await button('确认生成').click()
        await expect(page.getByText('已保存到本机库并加入项目素材')).toBeVisible({ timeout: 15000 })
        await page.screenshot({ path: info.outputPath('migration-posters.png') })
        await plan.click()
        await button('选择第 2 张').click()
        await expect(page.getByAltText('计划产出')).toHaveCount(3)
        await page.screenshot({ path: info.outputPath('migration-plan.png') })
        await button('核对视频参数').click()
        await expect(page.getByLabel('时长')).toHaveValue('6')
        await page.getByRole('button', { name: /生成视频 · 预计/ }).click()
        expect(await posts()).toHaveLength(3)
        await button('确认扣费并生成').click()
      } else {
        await plan.click()
        await expect(button('选择第 2 张')).toHaveAttribute('aria-pressed', 'true')
        await button('关闭计划').click()
        await button('视频创作').click()
      }
      await expect(button('已加入项目素材 · 查看')).toBeVisible({ timeout: 18000 })
      const file = info.outputPath('output-' + restart + '.webm')
      await saveDownload(app, page.getByRole('link', { name: '下载视频' }), file)
      expect((await readFile(file)).toString('base64')).toBe(clip)
      expect(await posts()).toHaveLength(restart ? 0 : 4)
      await page.screenshot({ path: info.outputPath('migration-video-' + restart + '.png') })
      if (restart) {
        await plan.click()
        const videoStep = page.getByRole('dialog', { name: '创作计划' }).getByRole('article').last()
        await videoStep.getByRole('button', { name: '引用项目素材' }).click()
        await videoStep.getByRole('button', { name: /视频 \d+ ×/ }).click()
        await expect(page.getByText(/需在视频页读取参考时长后核价/)).toBeVisible()
        await button('核对视频参数').click()
        await expect(page.locator('.av-references')).toContainText('项目视频')
        expect(await posts()).toHaveLength(0)
      }
    } finally {
      await app.close()
    }
  }
})

test('independent project queue binds to origin while inactive and never resubmits a waiting job', async ({}, info) => {
  test.setTimeout(75000)
  const app = await launchOffline({
    args: ['--user-data-dir=' + info.outputPath('queue'), '.'],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
  })
  try {
    const page = await app.firstWindow()
    await expect(page.locator('[data-wb="frame"]')).toBeVisible()
    const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
    await app.evaluate((_, png) => {
      const calls: string[] = []
      Reflect.set(globalThis, 'calls', calls)
      globalThis.fetch = async (url, init) => {
        const path = new URL(String(url)).pathname
        if (path === '/v1/models') return Response.json({ data: [{ id: 'gpt-image-2' }] })
        if (path !== '/v1/images/generations') throw Error('offline')
        calls.push(JSON.parse(String(init?.body)).prompt)
        if (calls.length === 1) await new Promise((resolve) => Reflect.set(globalThis, 'release', resolve))
        return Response.json({ data: [{ b64_json: png }] })
      }
    }, png)
    const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
    const calls = () => app.evaluate(() => Reflect.get(globalThis, 'calls'))
    await page.evaluate(() => window.workbench!.connect('offline-image-1234'))
    await page.reload()
    await expect(button('添加附件')).toBeVisible()
    const submit = async (text: string) => {
      await page.getByLabel('图片提示词').fill(text)
      await button('生成图片').click()
      await button('确认生成').click()
    }
    await button('图片创作').click()
    await submit('第一项目')
    await expect.poll(calls).toEqual(['第一项目'])
    await button('← 返回工作台').click()
    await button('新建项目').click()
    await page.getByLabel('项目名称').fill('春茶包装')
    await button('创建').click()
    await expect(page.getByLabel('任务输入')).toBeVisible()
    await button('图片创作').click()
    await submit('第二项目')
    await button('任务中心').click()
    await button('暂停后续任务').click()
    await expect(button('移出队列')).toBeVisible()
    await page.screenshot({ path: info.outputPath('migration-queue.png') })
    await app.evaluate(() => Reflect.get(globalThis, 'release')())
    await expect(button('取消本次生成')).toHaveCount(0)
    expect(await calls()).toEqual(['第一项目'])
    const stored = await page.evaluate(() =>
      Object.keys(localStorage)
        .filter((k) => k.startsWith('atstudio.image.history.v1:'))
        .flatMap((k) => JSON.parse(localStorage[k])),
    )
    expect(stored.find((r) => r.prompt === '第一项目')).toMatchObject({ status: 'done', unbound: [] })
    await page.reload()
    await expect(button('添加附件')).toBeVisible()
    await button('图片创作').click()
    await expect(button('恢复参数')).toBeVisible()
    await button('恢复参数').click()
    await expect(page.getByLabel('图片提示词')).toHaveValue('第二项目')
    await expect(page.getByText('第一项目', { exact: true })).toHaveCount(0)
    expect(await calls()).toEqual(['第一项目'])
  } finally {
    await app.close()
  }
})
