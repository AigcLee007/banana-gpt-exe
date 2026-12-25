import { expect, test } from '@playwright/test'
import { launchOffline } from './offline'
import type {} from '../../src/workbench/runtime/contracts'

test('batch organize across filters, reload and combine a verified image with a project text', async ({}, info) => {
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
    const image = page.getByLabel('选择图片', { exact:true })
    const doc = page.getByLabel('选择brief.md', { exact:true })
    await image.check()
    await page.getByLabel('导入项目文件').setInputFiles({ name:'brief.md', mimeType:'text/markdown', buffer:Buffer.from('清晨茶园') })
    await page.getByLabel('搜索项目素材和文件').fill('brief')
    await expect(image).toHaveCount(0)
    await doc.check()
    await page.getByLabel('批量分类').fill('宣传片')
    await button('移入分类').click()
    await page.getByLabel('批量标签').fill('茶园 春季 茶园')
    await button('添加标签').click()
    await button('批量收藏').click()
    await page.reload()
    await tab.click()
    const filter = page.getByLabel('按分类筛选')
    await filter.selectOption({ label:'未分类' })
    await expect(doc).toHaveCount(0)
    await expect(page.getByText('没有匹配的项目素材')).toBeVisible()
    await filter.selectOption({ label:'宣传片' })
    await button('只看收藏').click()
    await page.getByLabel('搜索项目素材和文件').fill('春季 茶园')
    await expect(button('#茶园')).toHaveCount(2)
    await doc.check()
    await image.check()
    await page.screenshot({ path:info.outputPath('migration-library.png') })
    await button('组合为图片提示词与参考图').click()
    await expect(page.getByLabel('图片提示词', { exact:true })).toHaveValue('清晨茶园')
    await expect(page.getByAltText('参考图 1', { exact:true })).toBeVisible()
    await page.getByRole('button',{name:/^创作计划/}).click()
    await button('引用项目文件').click()
    await page.getByRole('button',{name:/brief.md ·/}).click()
    await button('加入创作目标').click()
    await expect(page.getByLabel('创作目标')).toHaveValue(/清晨茶园/)
    await button('本机拆分').click()
    await button('引用项目素材').click()
    await page.getByRole('button',{name:/图片 300 × 150/}).click()
    await page.screenshot({path:info.outputPath('migration-sources.png')})
    await button('核对图片参数').click()
    await expect(page.getByAltText('参考图 1',{exact:true})).toBeVisible()
  } finally { await app.close() }
})
