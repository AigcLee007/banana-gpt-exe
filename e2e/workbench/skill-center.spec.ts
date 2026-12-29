import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { strFromU8, strToU8, zipSync, unzipSync } from 'fflate'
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
    for (const [name,text] of [['茶.txt','云岫春茶\n=1+2'],['销量.txt','10\n20\n一\n二\n三\n四\n五\n六\n七\n八'],['另.txt','unselected-123']]) {
      await page.getByLabel('导入项目文件').setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from(text)})
      await expect(docs.getByText(name)).toBeVisible()
    }
    await button('技能中心').click()
    const panel = page.getByRole('dialog',{name:'技能中心'})
    await panel.getByRole('checkbox',{name:/茶.txt/}).check()
    await panel.getByRole('checkbox',{name:/销量.txt/}).check()
    await button('授权所选资料并启用').click()
    await button('生成预览').click()
    await expect(panel.locator('pre').first()).toContainText('云岫春茶')
    await expect(panel).not.toContainText('unselected-123')
    await button('连接本地 MCP').click()
    await button('统计所选文字').click()
    await expect(panel).toContainText('茶.txt · 2 行 · 9 字符')
    await button('断开 MCP').click()
    await expect(button('连接本地 MCP')).toBeVisible()
    await page.screenshot({path:info.outputPath('skills.png')})
    for (const [label,ext,part] of [['Word','docx','word/document.xml'],['Excel','xlsx','xl/worksheets/sheet1.xml']]) {
      const file = info.outputPath('tea.'+ext)
      await saveDownload(app,button('下载 '+label),file)
      const body = strFromU8(unzipSync(await readFile(file))[part])
      expect(body).toContain('云岫春茶')
      expect(body).not.toMatch(/unselected-123|<f>/)
    }
    const png = await page.evaluate(()=>{
      const canvas = document.createElement('canvas')
      canvas.width=120; canvas.height=60
      canvas.getContext('2d')!.fillRect(0,0,100,50)
      return canvas.toDataURL().split(',')[1]
    })
    await panel.locator('input[type=file]').setInputFiles({name:'茶.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
    for (const ext of ['pptx','pdf']) {
      const file = info.outputPath('tea.'+ext)
      await saveDownload(app,button('下载 '+ext.toUpperCase()),file).catch(async e=>{
        throw Error((await panel.innerText())+' '+e)
      })
    }
    await button('关闭技能中心').click()
    await button('技能中心').click()
    await button('生成预览').click()
    await expect(panel.locator('pre').first()).toBeVisible()
    await button('连接本地 MCP').click()
    await expect(button('统计所选文字')).toBeVisible()
    await button('撤销授权').click()
    await expect(button('统计所选文字')).toHaveCount(0)
    await expect(button('授权所选资料并启用')).toBeDisabled()
    await expect(panel.locator('pre')).toHaveCount(0)
    await expect(button('下载 Excel')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    const upload = page.getByLabel('导入项目文件')
    for (const ext of ['docx','xlsx','pptx','pdf']) {
      await upload.setInputFiles(info.outputPath('tea.'+ext))
      await expect(button('添加文档')).toBeEnabled({timeout:20000})
      expect(await docs.getByRole('alert').allTextContents(), ext).toEqual([])
      await docs.getByText('tea.'+ext+'.txt',{exact:true}).click()
      await expect(docs.locator('pre')).toContainText('云岫春茶')
      if (ext === 'pptx') await expect(docs.locator('pre')).toContainText('第 3 页')
      if (ext === 'pdf') await expect(docs.locator('pre')).toContainText('第 2 页')
    }
    // Third-party packages can include inert printer metadata and empty
    // protection tags. Confirm real numeric cells, then reject active protection.
    const book = unzipSync(await readFile(info.outputPath('tea.xlsx')))
    const workbook = strFromU8(book['xl/workbook.xml'])
    book['xl/printerSettings/printerSettings1.bin'] = new Uint8Array([1])
    book['xl/worksheets/sheet1.xml'] = strToU8('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row><c r="A1"><v>10</v></c><c r="B1"><v>20</v></c></row></sheetData></worksheet>')
    for (const locked of [false,true]) {
      const tag = locked ? '<workbookProtection lockStructure="1"/>' : '<workbookProtection/>'
      book['xl/workbook.xml'] = strToU8(workbook.replace('<sheets>',tag+'<sheets>'))
      await upload.setInputFiles({name:'sales.xlsx',mimeType:'application/octet-stream',buffer:Buffer.from(zipSync(book))})
      await expect(button('添加文档')).toBeEnabled({timeout:20000})
      if (locked) await expect(docs.getByRole('alert')).toBeVisible()
      else {
        await docs.getByText('sales.xlsx.txt',{exact:true}).click()
        await expect(docs.locator('pre')).toContainText('10 20')
      }
    }
    const source = unzipSync(await readFile(info.outputPath('tea.docx')))
    const rel = '<Relationships><Relationship TargetMode="External" Target="https://invalid.example"/></Relationships>'
    for (const buffer of [Buffer.from('bad'),zipSync({...source,'word/vbaProject.bin':new Uint8Array(1)}),
      zipSync({...source,'word/_rels/document.xml.rels':strToU8(rel)}),zipSync({...source,'large.xml':new Uint8Array(9*1024*1024)})]) {
      await upload.setInputFiles({name:'bad.docx',mimeType:'application/octet-stream',buffer:Buffer.from(buffer)})
      await expect(button('添加文档')).toBeEnabled({timeout:20000})
      await expect(docs.getByRole('alert')).toBeVisible()
      await expect(docs.getByText('bad.docx.txt')).toHaveCount(0)
    }
  } finally { await app.close() }
})
