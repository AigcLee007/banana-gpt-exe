import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import type {} from '../../src/workbench/runtime/contracts'
import { launchOffline } from './offline'
import { saveDownload } from './saveDownload'

test('local compilation reads only selected copies, exports and revokes', async ({}, info) => {
  test.setTimeout(120000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const app = await launchOffline({ executablePath,
    args: ['--user-data-dir=' + info.outputPath('profile'), ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1', AITTCO_WORKBENCH_AGENT_PREVIEW:'1' },
  })
  try {
    const page = await app.firstWindow()
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setContentSize(1200,740)
      globalThis.fetch = async url => {
        if (new URL(String(url)).pathname !== '/v1/models') throw Error('offline')
        return Response.json({data:[{id:'gpt-6-astra'}]})
      }
    })
    await page.route(/^https?:/, route => route.abort())
    await expect(page.locator('[data-wb="frame"]')).toBeVisible()
    await page.evaluate(() => window.workbench!.connect('offline-workbench-1234'))
    await page.reload()
    const button = (name:string) => page.getByRole('button',{name,exact:true})
    await expect(button('技能中心')).toBeEnabled({timeout:30000})
    await button('技能中心').click()
    await button('去素材库添加').click()
    const docs = page.getByRole('region',{name:'项目文件'})
    for (const [name,text] of [['茶.txt','云岫春茶\n=1+2'],['另.txt','unselected-123']]) {
      await page.getByLabel('导入项目文件').setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from(text)})
      await expect(docs.getByText(name)).toBeVisible()
    }
    await button('技能中心').click()
    const panel = page.getByRole('dialog',{name:'技能中心'})
    await panel.getByRole('checkbox',{name:/茶.txt/}).check()
    await button('授权所选资料并启用').click()
    await button('生成预览').click()
    await expect(panel.locator('pre')).toContainText('云岫春茶')
    await expect(panel).not.toContainText('unselected-123')
    await page.screenshot({path:info.outputPath('skills.png')})
    for (const [label,ext,part] of [['Word','docx','word/document.xml'],['Excel','xlsx','xl/worksheets/sheet1.xml']]) {
      const file = info.outputPath('tea.'+ext)
      await saveDownload(app,button('下载 '+label),file)
      const body = strFromU8(unzipSync(await readFile(file))[part])
      expect(body).toContain('云岫春茶')
      expect(body).not.toMatch(/unselected-123|<f>/)
    }
    await button('关闭技能中心').click()
    await button('技能中心').click()
    await button('生成预览').click()
    await expect(panel.locator('pre')).toBeVisible()
    await button('撤销授权').click()
    await expect(button('授权所选资料并启用')).toBeDisabled()
    await expect(panel.locator('pre')).toHaveCount(0)
    await expect(button('下载 Excel')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
  } finally { await app.close() }
})
