import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import type {} from '../../src/workbench/runtime/contracts'
import { launchOffline } from './offline'
import { saveDownload } from './saveDownload'

test('project files survive restart, transfer only on demand and stay in their project', async ({}, info) => {
  test.setTimeout(100000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const text = '茶园晨光，远山与薄雾'
  for (const restart of [false,true]) {
    const app = await launchOffline({ executablePath,
      args: ['--user-data-dir=' + info.outputPath('profile'), ...(executablePath ? [] : ['.'])],
      env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
    })
    try {
      await app.firstWindow()
      await app.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0]?.setContentSize(1500,920)
        globalThis.fetch = async url => {
          if (url !== 'https://vip.aittco.com/v1/models') throw Error('offline')
          return Response.json({data:[{id:'gpt-6-astra'}]})
        }
      })
      const page = await app.firstWindow()
      await page.route(/^https?:/, route => route.abort())
      await expect(page.locator('[data-wb="frame"]')).toBeVisible()
      if (!restart) {
        await page.evaluate(() => window.workbench!.connect('offline-workbench-1234'))
        await page.reload()
      }
      const button = (name:string) => page.getByRole('button',{name,exact:true})
      await expect(button('添加附件')).toBeVisible()
      const tab = page.getByRole('tab',{name:'素材'})
      await tab.click()
      const docs = page.getByRole('region',{name:'项目文件'})
      if (!restart) await page.getByLabel('导入项目文件').setInputFiles({name:'brief.md',mimeType:'text/markdown',buffer:Buffer.from(text)})
      await docs.getByText('brief.md').click()
      await expect(docs.locator('pre')).toHaveText(text)
      if (!restart) continue
      await button('加入对话草稿').click()
      await expect(page.getByLabel('任务输入')).toHaveValue('【brief.md】\n'+text)
      await page.screenshot({path:info.outputPath('native-documents.png')})
      const file = info.outputPath('brief.md')
      await saveDownload(app,button('下载文件'),file)
      expect(await readFile(file,'utf8')).toBe(text)
      await button('作为图片提示词').click()
      await expect(page.getByLabel('图片提示词',{exact:true})).toHaveValue(text)
      await button('← 返回工作台').click()
      await button('新建项目').click()
      await page.getByLabel('项目名称').fill('独立项目')
      await button('创建').click()
      if (await tab.getAttribute('aria-selected') !== 'true') await tab.click()
      await expect(docs).toContainText('0 / 40')
      await expect(page.getByLabel('任务输入')).toHaveValue('')
    } finally { await app.close() }
  }
})
