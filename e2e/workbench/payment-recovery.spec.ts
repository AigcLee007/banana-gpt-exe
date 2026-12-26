import { test, expect } from '@playwright/test'
import { launchOffline } from './offline'
import { clip } from './videoClip'
import type {} from '../../src/workbench/runtime/contracts'

test('P06 declines, caps, dropped image receipts and interrupted video polling survive restart without repost', async ({}, info) => {
  test.setTimeout(150000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  for (const restart of [false, true]) {
    const app = await launchOffline({
      executablePath,
      args: ['--user-data-dir=' + info.outputPath('recovery'), ...(executablePath ? [] : ['.'])],
      env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
    })
    try {
      const p = await app.firstWindow()
      p.setDefaultTimeout(18000)
      await app.evaluate(
        (_, { restart, clip }) => {
          const calls: string[] = []
          Reflect.set(globalThis, 'recoveryCalls', calls)
          globalThis.fetch = async (url, init) => {
            const path = new URL(String(url)).pathname
            if (path === '/v1/models')
              return Response.json({ data: [{ id: 'gpt-image-2' }, { id: 'MiniMax-H3' }] })
            calls.push((init?.method || 'GET') + ' ' + path)
            if (restart && init?.method === 'POST') throw Error('no create')
            if (path === '/v1/images/generations') throw Error('network disconnected after create')
            if (path === '/v1/videos') return Response.json({ id: 'paid-1', status: 'queued' })
            if (!restart) throw Error('offline')
            if (path === '/v1/videos/paid-1') return Response.json({ id: 'paid-1', status: 'completed' })
            if (path === '/v1/videos/paid-1/content') return new Response(Buffer.from(clip, 'base64'))
            throw Error('unexpected')
          }
        },
        { restart, clip },
      )
      const calls = () => app.evaluate(() => Reflect.get(globalThis, 'recoveryCalls') as string[])
      const button = (name: string) => p.getByRole('button', { name, exact: true }).first()
      await expect(p.locator('[data-wb="frame"]')).toBeVisible()
      if (!restart) {
        await p.evaluate(() => window.workbench!.connect('offline-test-1234'))
        await p.reload()
      }
      await button('图片创作').click()
      await p.getByLabel('图片提示词').fill('春茶')
      if (!restart) {
        await button('生成图片').click()
        await button('返回修改').click()
        expect(await calls()).toEqual([])
        await button('生成图片').click()
        const cap = p.locator('.ic-confirm input[inputmode=decimal]')
        await cap.fill('0.001')
        await expect(button('确认生成')).toBeDisabled()
        await cap.fill('10')
        await button('确认生成').click()
      }
      await expect(p.getByText(/提交结果待核对，可能已经计费/)).toBeVisible()
      await button('生成图片').click()
      await expect(button('确认生成')).toBeDisabled()
      await button('返回修改').click()
      await button('视频创作').click()
      if (!restart) {
        await p.getByLabel('视频提示词').fill('春茶短片')
        await p.getByRole('button', { name: /生成视频 · 预计/ }).click()
        await button('确认扣费并生成').click()
        await expect.poll(calls).toContain('GET /v1/videos/paid-1')
        const before = (await calls()).length
        await p.evaluate(() => window.dispatchEvent(new Event('online')))
        await expect.poll(async () => (await calls()).length).toBeGreaterThan(before)
        await p.getByRole('button', { name: /生成视频 · 预计/ }).click()
        await expect(button('确认扣费并生成')).toBeDisabled()
        await button('返回修改').click()
      } else {
        await expect(button('已加入项目素材 · 查看')).toBeVisible({ timeout: 20000 })
        expect(await calls()).toContain('GET /v1/videos/paid-1/content')
      }
      expect((await calls()).filter((c) => c.startsWith('POST'))).toEqual(
        restart ? [] : ['POST /v1/images/generations', 'POST /v1/videos'],
      )
    } finally {
      await app.close()
    }
  }
})
