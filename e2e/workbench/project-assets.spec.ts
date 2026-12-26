import { saveDownload } from './saveDownload'
import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { launchOffline } from './offline'
import type {} from '../../src/workbench/runtime/contracts'

test('project panel restores only bound local previews and clears them on project change', async ({ browser }, info) => {
  test.setTimeout(90000)
  const context = await browser.newContext({ viewport: { width: 320, height: 180 },
    recordVideo: { dir: info.outputPath('recording'), size: { width: 320, height: 180 } } })
  const sample = await context.newPage()
  const video = sample.video()!
  try {
    await sample.setContent('<style>body{background:#479876}div{width:24px;height:24px;margin-top:72px;background:white;animation:slide 1s linear infinite}@keyframes slide{to{transform:translateX(260px)}}</style><div></div>')
    await sample.evaluate(() => new Promise(resolve => setTimeout(resolve, 1200)))
  } finally { await context.close() }
  const bytes = await readFile(await video.path())
  const profile = info.outputPath('asset-profile')
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const launch = () => launchOffline({ executablePath,
    args: ['--user-data-dir=' + profile, ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
  })
  const app = await launch()
  try {
    const page = await app.firstWindow()
    await page.waitForURL('app://local/index.html')
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setContentSize(1568, 986)
      globalThis.fetch = async url => {
        if (url !== 'https://vip.aittco.com/v1/models') throw Error('offline')
        return Response.json({ data: [{ id: 'gpt-6-astra' }] })
      }
    })
    await page.route(/^https?:/, route => route.abort())
    await expect(page.locator('[data-wb="frame"]')).toBeVisible()
    await page.evaluate(() => window.workbench!.connect('offline-workbench-1234'))
    await page.reload()
    await expect(page.locator('[data-wb="model"]')).toContainText('GPT-6 Astra')
    await page.evaluate(() => window.workbench!.startExample(crypto.randomUUID(), 'completed'))
    const { DatabaseSync } = createRequire(join(process.cwd(), 'package.json'))('node:sqlite')
    function openIndex(readOnly = false) {
      const db = new DatabaseSync(join(profile, 'workbench', 'runtime.sqlite'), { readOnly })
      db.exec('PRAGMA busy_timeout=3000')
      return db
    }
    const db = openIndex()
    try {
      const bind = db.prepare(`INSERT INTO project_assets
        (project_id,profile_id,thread_id,asset_id,storage,storage_id,output_index,mime,width,height,removed_at)
        SELECT project_id,profile_id,thread_id,?,?,?,0,?,1,1,? FROM runs WHERE model_id='tool-example' LIMIT 1`)
      for (const id of ['kept', 'removed', 'missing']) {
        expect(bind.run('image:' + id, 'images', id, 'image/png', id === 'removed' ? 1 : null).changes).toBe(1)
      }
      bind.run('media:clip', 'media', 'clip', 'video/webm', null)
    } finally { db.close() }
    await page.waitForFunction(async () => (await indexedDB.databases()).some(db => db.name === 'gpt-image-playground' && db.version === 9))
    await page.evaluate(async bytes => {
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#43769a'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      const dataUrl = canvas.toDataURL()
      const blob = new Blob([new Uint8Array(bytes)], { type: 'video/webm' })
      if (!blob.size) throw Error('Empty test recording')
      const probe = document.createElement('video')
      const source = URL.createObjectURL(blob)
      try {
        await new Promise<void>((resolve, reject) => {
          probe.onloadedmetadata = () => resolve()
          probe.onerror = () => reject(Error(`${blob.size} bytes: ${probe.error?.message}`))
          probe.src = source
        })
        if (probe.videoWidth !== 320) throw Error(`Recorded width ${probe.videoWidth}`)
      } finally { URL.revokeObjectURL(source) }
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('gpt-image-playground')
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(['images', 'media', 'videoAssets'], 'readwrite')
          for (const id of ['kept', 'removed', 'unbound']) tx.objectStore('images').put({ id, dataUrl, source: 'generated' })
          tx.objectStore('videoAssets').put({ id: 'clip', type: 'video', mime: 'video/webm' })
          tx.objectStore('media').put({ id: 'clip', blob, mime: 'video/webm', size: blob.size, uploadedAt: 123 })
          tx.oncomplete = () => resolve()
          tx.onabort = () => reject(tx.error)
        })
      } finally { db.close() }
    }, Array.from(bytes))
    const tab = page.getByRole('tab', { name: '素材' })
    await tab.click()
    const panel = page.getByRole('region', { name: '项目素材', exact: true })
    await expect(panel).toContainText('图片 · 300 × 150')
    await expect(panel).toContainText(/视频 · 320 × 180 · [\d.]+ 秒/)
    const repaired = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('gpt-image-playground')
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction(['media', 'videoAssets', 'mediaPosters'])
          const asset = tx.objectStore('videoAssets').get('clip')
          const poster = tx.objectStore('mediaPosters').get('clip')
          const media = tx.objectStore('media').get('clip')
          tx.oncomplete = () => resolve([asset.result.width, asset.result.height, asset.result.duration > 0,
            poster.result?.blob.type, media.result.blob.size, media.result.width == null])
          tx.onabort = () => reject(tx.error)
        })
      } finally { db.close() }
    })
    expect(repaired).toEqual([320, 180, true, 'image/jpeg', bytes.length, true])
    await expect(panel).toContainText('1 项素材暂不可用')
    await expect(panel.locator('figure')).toHaveCount(2)
    await panel.getByText('刷新素材').click()
    await expect.poll(() => panel.locator('img').evaluateAll(images => images.filter(img => (img as HTMLImageElement).naturalWidth > 0).length)).toBe(2)
    await panel.screenshot({ path: info.outputPath('assets.png') })
    await panel.getByRole('button', { name: '查看原图' }).click()
    await expect(panel.getByAltText('项目原图')).toHaveJSProperty('naturalWidth', 300)
    await saveDownload(app,panel.getByText('下载原件'),info.outputPath('original.png'))
    expect((await readFile(info.outputPath('original.png'))).readUInt32BE(16)).toBe(300)
    await panel.getByText('用作画布背景').click()
    await expect(page.getByText('移除照片')).toBeVisible()
    await expect.poll(() => page.locator('.ats-stage canvas').evaluate((c:HTMLCanvasElement) =>
      [...c.getContext('2d')!.getImageData(0,0,1,1).data])).toEqual([67,118,154,255])
    await page.getByText('← 返回工作台').click()
    await panel.getByRole('button', { name: '预览视频' }).click()
    await expect(panel.getByAltText('项目原图')).toHaveCount(0)
    await expect(panel.locator('video')).toHaveJSProperty('videoWidth', 320)
    await panel.locator('video').evaluate(video => video.play())
    await expect.poll(() => panel.locator('video').evaluate(video => video.currentTime)).toBeGreaterThan(0)
    await panel.screenshot({ path: info.outputPath('preview.png') })
    const player = await panel.locator('video').elementHandle()
    await panel.getByRole('button', { name: '收起预览' }).click()
    await expect(panel.locator('video')).toHaveCount(0)
    await expect.poll(() => player!.evaluate(video => video.paused && !video.hasAttribute('src'))).toBe(true)
    const revoke = openIndex()
    try {
      expect(revoke.prepare("UPDATE project_assets SET removed_at=2 WHERE storage_id='kept'").run().changes).toBe(1)
    } finally { revoke.close() }
    await panel.getByRole('button', { name: '查看原图' }).click()
    await expect(panel).toContainText('原件暂不可用')
    await expect(panel.getByAltText('项目原图')).toHaveCount(0)
    await panel.getByRole('button', { name: '预览视频' }).click()
    await expect(panel.locator('video')).toHaveJSProperty('videoWidth', 320)
    const extra = openIndex()
    try {
      const add = extra.prepare(`INSERT INTO project_assets
        (project_id,profile_id,thread_id,asset_id,storage,storage_id,output_index,mime,width,height)
        SELECT project_id,profile_id,thread_id,?,'images',?,0,'image/png',1,1 FROM runs WHERE model_id='tool-example' LIMIT 1`)
      for (let i = 0; i < 11; i++) add.run(`image:missing-${i}`, `missing-${i}`)
    } finally { extra.close() }
    await panel.getByRole('button', { name: '检查全部素材' }).click()
    await expect(panel).toContainText('全项目已检查 13 项，12 项暂不可用')
    await expect(panel).toContainText('本组有 11 项素材暂不可用')
    await expect(panel.getByRole('button', { name: '下一组素材' })).toBeEnabled()
    await expect(panel.locator('video')).toHaveCount(0)
    await panel.screenshot({ path: info.outputPath('checked.png') })
    await page.getByRole('button', { name: '新建项目', exact: true }).click()
    await page.getByLabel('项目名称').fill('独立项目')
    await page.getByRole('button', { name: '创建', exact: true }).click()
    if (await tab.getAttribute('aria-selected') !== 'true') await tab.click()
    await expect(panel).toContainText('当前项目暂无绑定素材')
    await expect(panel).not.toContainText('已检查')
    await expect(panel.locator('figure')).toHaveCount(0)
    await expect(panel.locator('video')).toHaveCount(0)
    const choose = panel.getByRole('button', { name: '从本机添加' })
    const picker = panel.getByRole('group', { name: '选择本机素材' })
    const add = picker.getByRole('button', { name: '添加到项目' })
    await choose.click()
    await expect(add).toHaveCount(3)
    await panel.screenshot({ path: info.outputPath('picker.png') })
    await page.evaluate(() => localStorage.setItem('aap:studio-local-owner:image:unbound', '[22]'))
    await add.last().click()
    await expect(picker.getByRole('alert')).toBeVisible()
    await page.evaluate(async () => {
      localStorage.removeItem('aap:studio-local-owner:image:unbound')
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('gpt-image-playground')
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      try {
        const tx = db.transaction('images', 'readwrite')
        tx.objectStore('images').put({ id: 'unbound', source: 'generated', dataUrl: document.createElement('canvas').toDataURL() })
        await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error) })
      } finally { db.close() }
    })
    await add.last().click()
    await expect(add.last()).toBeEnabled()
    await expect(picker.getByRole('alert')).toBeVisible()
    await add.first().click()
    await expect(panel).toContainText('已添加到当前项目')
    await panel.getByText('查看原图').click()
    await expect(panel.getByAltText('项目原图')).toHaveJSProperty('naturalWidth', 300)
    await choose.click()
    await add.first().click()
    await expect(panel).toContainText('当前项目已有这项素材')
    await choose.click()
    // Simulate an older client that retained the original without its video index.
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve,reject) => {
        const req = indexedDB.open('gpt-image-playground')
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      try {
        const tx = db.transaction('videoAssets','readwrite')
        tx.objectStore('videoAssets').delete('clip')
        await new Promise<void>((resolve,reject) => {tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error)})
      } finally {db.close()}
    })
    await picker.getByText('本机视频').click()
    await expect(add).toHaveCount(1)
    await add.click()
    await expect(panel).toContainText('已添加到当前项目')
    await panel.getByText('预览视频').click()
    await expect(panel.locator('video')).toHaveJSProperty('videoWidth', 320)
    await page.reload()
    await tab.click()
    await expect(panel.locator('figure')).toHaveCount(2)
    const verify = openIndex(true)
    try {
      expect(verify.prepare("SELECT count(DISTINCT project_id) AS n FROM project_assets WHERE storage_id='clip' AND removed_at IS NULL").get().n).toBe(2)
      expect(verify.prepare("SELECT count(*) AS n FROM project_assets WHERE storage_id='unbound'").get().n).toBe(0)
    } finally { verify.close() }
    await panel.getByText('预览视频').click()
    await panel.getByText('移出项目').click()
    await panel.getByText('取消').click()
    await expect(panel.locator('video')).toHaveJSProperty('videoWidth', 320)
    await panel.getByText('移出项目').click()
    await panel.getByText('确认移出').click()
    await expect(panel).toContainText('已移出项目，本机原件保留')
    await expect(panel.locator('figure')).toHaveCount(1)
    await page.reload()
    await tab.click()
    await expect(panel.locator('figure')).toHaveCount(1)
    const after = openIndex(true)
    try {
      expect(after.prepare("SELECT count(*) AS n FROM project_assets WHERE storage_id='clip' AND removed_at IS NULL").get().n).toBe(1)
    } finally { after.close() }
    await choose.click()
    await picker.getByText('本机视频').click()
    await add.click()
    await expect(panel).toContainText('已添加到当前项目')
    await panel.getByText('预览视频').click()
    await expect(panel.locator('video')).toHaveJSProperty('videoWidth', 320)
    await panel.getByText('移出项目').click()
    await panel.getByText('确认移出').click()
    await expect(panel.locator('figure')).toHaveCount(1)
  } finally { await app.close() }
  const restarted = await launch()
  try {
    const page = await restarted.firstWindow()
    const tab = page.getByRole('tab', { name: '素材' })
    await tab.click()
    const panel = page.getByRole('region', { name: '项目素材', exact: true })
    await expect(panel.locator('figure')).toHaveCount(1)
    await panel.getByText('查看原图').click()
    await expect(panel.getByAltText('项目原图')).toHaveJSProperty('naturalWidth', 300)
    await page.locator('.ats-project button[title][aria-expanded="false"].ats-n').first().click()
    await page.locator('.ats-task-row button[title]:not([aria-current])').first().click()
    if (await tab.getAttribute('aria-selected') !== 'true') await tab.click()
    await panel.getByText('预览视频').click()
    await expect(panel.locator('video')).toHaveJSProperty('videoWidth', 320)
    await panel.screenshot({ path: info.outputPath('shared-after-restart.png') })
  } finally { await restarted.close() }
})
