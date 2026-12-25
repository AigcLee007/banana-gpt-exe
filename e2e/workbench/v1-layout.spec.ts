import { expect, test } from '@playwright/test'
import { launchOffline } from './offline'
import type {} from '../../src/workbench/runtime/contracts'

test('desktop relaunch restores the split, library and last editor without restoring approval', async ({}, info) => {
  test.setTimeout(80000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  for (const reopen of [false, true]) {
    const app = await launchOffline({ executablePath, args: ['--user-data-dir=' + info.outputPath('profile'), ...(executablePath ? [] : ['.'])],
      env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' } })
    try {
      const page = await app.firstWindow()
      await expect(page.locator('[data-wb="frame"]')).toBeVisible()
      await app.evaluate(({BrowserWindow}) => {
        BrowserWindow.getAllWindows()[0].setContentSize(1500,900)
        globalThis.fetch = async url => {
          if (new URL(String(url)).pathname === '/v1/models') return Response.json({data:[{id:'gpt-image-2'}]})
          throw Error('unexpected')
        }
      })
      const button = (name:string) => page.getByRole('button',{name,exact:true}).first()
      const divider = page.getByRole('separator',{name:'调整对话宽度'})
      if (!reopen) {
        await page.evaluate(()=>window.workbench!.connect('offline-workbench-1234'))
        await page.reload()
        await divider.press('ArrowLeft')
        await expect(divider).toHaveAttribute('aria-valuenow','47')
        await button('素材库').click()
        await button('图片创作').click()
        await button('本机编辑').click()
        await page.getByLabel('画面文字').fill('山间茶社')
        await button('4:5').click()
        await button('AI 图片生成').click()
        await page.getByLabel('图片提示词').fill('春茶采摘季')
        await button('生成图片').click()
        await expect(button('确认生成')).toBeVisible()
        await button('收起侧栏').click()
        await expect(button('打开侧栏')).toBeVisible()
      } else {
        await expect(divider).toHaveAttribute('aria-valuenow','47')
        await expect(page.getByRole('tab',{name:'素材'})).toHaveAttribute('aria-selected','true')
        await button('打开侧栏').click()
        await page.screenshot({path:info.outputPath('v1-layout.png')})
        await button('继续上次图片创作').click()
        await expect(page.getByLabel('图片提示词')).toHaveValue('春茶采摘季')
        await expect(button('确认生成')).toHaveCount(0)
        await button('本机编辑').click()
        await expect(page.getByLabel('画面文字')).toHaveValue('山间茶社')
        await expect(button('4:5')).toHaveAttribute('aria-pressed','true')
        await page.screenshot({path:info.outputPath('v1-canvas.png')})
        await button('用画布作参考图').click()
        await expect(page.getByAltText('参考图 1')).toHaveJSProperty('naturalWidth',864)
        await expect(page.getByLabel('图片提示词')).toHaveValue('山间茶社')
        await button('← 返回工作台').click()
        await page.evaluate(() => localStorage.setItem('gpt-image-playground', JSON.stringify({ version: 2, state: { settings: { theme: 'dark' } } })))
        await page.reload()
        await page.setViewportSize({width:900,height:720})
        await button('打开侧栏').click({timeout:5000})
        await expect(page.getByRole('complementary')).toBeVisible()
        await page.getByRole('complementary').getByRole('button',{name:'视频创作',exact:true}).click()
        await expect(page.getByLabel('视频提示词')).toBeVisible()
        await page.screenshot({path:info.outputPath('v1-dark.png')})
      }
    } finally { await app.close() }
  }
})
