import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import { launchOffline } from './offline'
import { saveDownload } from './saveDownload'
import type {} from '../../src/workbench/runtime/contracts'

test('organize project documents and media together, reopen and download verified originals', async ({}, info) => {
  test.setTimeout(100000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const app = await launchOffline({ executablePath,
    args: ['--user-data-dir=' + info.outputPath('profile'), ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
  })
  try {
    const page = await app.firstWindow()
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setContentSize(1500, 920)
      globalThis.fetch = async url => {
        if (url !== 'https://vip.aittco.com/v1/models') throw Error('offline')
        return Response.json({data:[{id:'gpt-6-astra'}]})
      }
    })
    await page.route(/^https?:/, route => route.abort())
    await expect(page.locator('[data-wb="frame"]')).toBeVisible()
    await page.evaluate(() => window.workbench!.connect('offline-workbench-1234'))
    await page.reload()
    await expect(page.getByRole('button', { name:'添加附件', exact:true })).toBeVisible()
    const tab = page.getByRole('tab', { name:'素材' })
    const button = (name:string) => page.getByRole('button', { name, exact:true })
    await tab.click()
    await page.waitForFunction(async () => (await indexedDB.databases()).some(db => db.name === 'gpt-image-playground' && db.version === 9))
    await page.evaluate(async () => {
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#487c69'
      ctx.fillRect(0, 0, 300, 150)
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('gpt-image-playground')
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction('images','readwrite')
          tx.objectStore('images').put({ id:'library-image', source:'generated', dataUrl:canvas.toDataURL() })
          tx.oncomplete = () => resolve()
          tx.onabort = () => reject(tx.error)
        })
      } finally { db.close() }
    })
    await button('从本机添加').click()
    await button('添加到项目').click()
    await button('名称与标签').click()
    await page.getByLabel('显示名称', { exact:true }).fill('森林主视觉')
    await page.getByLabel('素材标签').fill('茶园 春季')
    await button('保存整理').click()
    await button('收藏').click()
    await page.getByLabel('导入项目文件').setInputFiles({ name:'brief.md', mimeType:'text/markdown', buffer:Buffer.from('清晨') })
    await expect(page.getByText('brief.md')).toBeVisible()
    await page.reload()
    await tab.click()
    await page.getByLabel('搜索项目素材和文件').fill('茶园')
    await expect(page.getByText('森林主视觉')).toBeVisible()
    await expect(page.getByText('brief.md')).toHaveCount(0)
    await button('只看收藏').click()
    await page.getByLabel('选择森林主视觉').check()
    await button('重置筛选').click()
    await page.getByLabel('选择brief.md').check()
    await page.screenshot({ path:info.outputPath('v1-library.png') })
    const file = info.outputPath('library.zip')
    await saveDownload(app,button('下载 ZIP'),file)
    const archive = unzipSync(await readFile(file))
    expect(Buffer.from(archive['1-森林主视觉.png']).readUInt32BE(16)).toBe(300)
    expect(Buffer.from(archive['2-brief.md']).toString()).toBe('清晨')
  } finally { await app.close() }
})
