import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { launchOffline } from './offline'
import type {} from '../../src/workbench/runtime/contracts'

test('project panel restores only bound local previews and clears them on project change', async ({}, info) => {
  test.setTimeout(90000)
  const profile = info.outputPath('asset-profile')
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const app = await launchOffline({ executablePath,
    args: ['--user-data-dir=' + profile, ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
  })
  try {
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setContentSize(1568, 986)
      globalThis.fetch = async url => {
        if (url !== 'https://vip.aittco.com/v1/models') throw Error('offline')
        return Response.json({ data: [{ id: 'gpt-6-astra' }] })
      }
    })
    const page = await app.firstWindow()
    await page.route(/^https?:/, route => route.abort())
    await expect(page.locator('[data-wb="frame"]')).toBeVisible()
    await page.evaluate(() => window.workbench!.connect('offline-workbench-1234'))
    await page.reload()
    await expect(page.locator('[data-wb="model"]')).toHaveText('选择模型')
    await page.evaluate(() => window.workbench!.startExample(crypto.randomUUID(), 'completed'))
    const { DatabaseSync } = createRequire(join(process.cwd(), 'package.json'))('node:sqlite')
    const db = new DatabaseSync(join(profile, 'workbench', 'runtime.sqlite'))
    try {
      const bind = db.prepare(`INSERT INTO project_assets
        (project_id,profile_id,thread_id,asset_id,storage,storage_id,output_index,mime,width,height,removed_at)
        SELECT project_id,profile_id,thread_id,?,?,?,0,?,1,1,? FROM runs WHERE model_id='tool-example' LIMIT 1`)
      for (const id of ['kept', 'removed', 'missing']) {
        expect(bind.run('image:' + id, 'images', id, 'image/png', id === 'removed' ? 1 : null).changes).toBe(1)
      }
      bind.run('media:clip', 'media', 'clip', 'video/mp4', null)
    } finally { db.close() }
    await page.waitForFunction(async () => (await indexedDB.databases()).some(db => db.name === 'gpt-image-playground' && db.version === 9))
    await page.evaluate(async () => {
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#43769a'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      const dataUrl = canvas.toDataURL()
      ctx.fillStyle = '#479876'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      const poster = await new Promise<Blob>(resolve => canvas.toBlob(blob => resolve(blob!)))
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('gpt-image-playground')
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(['images', 'media', 'videoAssets', 'mediaPosters'], 'readwrite')
          for (const id of ['kept', 'removed', 'unbound']) tx.objectStore('images').put({ id, dataUrl, source: 'generated' })
          tx.objectStore('videoAssets').put({ id: 'clip', type: 'video', mime: 'video/mp4' })
          tx.objectStore('media').put({ id: 'clip', blob: new Blob(['fixture']), width: 320, height: 180, duration: 1.25, mime: 'video/mp4' })
          tx.objectStore('mediaPosters').put({ id: 'clip', blob: poster })
          tx.oncomplete = () => resolve()
          tx.onabort = () => reject(tx.error)
        })
      } finally { db.close() }
    })
    const tab = page.getByRole('tab', { name: '素材' })
    await tab.click()
    const panel = page.getByRole('region', { name: '项目素材' })
    await expect(panel).toContainText('图片 · 300 × 150')
    await expect(panel).toContainText('视频 · 320 × 180 · 1.25 秒')
    await expect(panel).toContainText('1 项素材暂不可用')
    await expect(panel.locator('figure')).toHaveCount(2)
    await panel.getByText('刷新素材').click()
    await expect.poll(() => panel.locator('img').evaluateAll(images => images.filter(img => (img as HTMLImageElement).naturalWidth > 0).length)).toBe(2)
    await panel.screenshot({ path: info.outputPath('assets.png') })
    await page.getByRole('button', { name: '新建项目', exact: true }).click()
    await page.getByLabel('项目名称').fill('独立项目')
    await page.getByRole('button', { name: '创建', exact: true }).click()
    if (await tab.getAttribute('aria-selected') !== 'true') await tab.click()
    await expect(panel).toContainText('当前项目暂无绑定素材')
    await expect(panel.locator('figure')).toHaveCount(0)
  } finally { await app.close() }
})
