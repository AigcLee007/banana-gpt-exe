import { expect, test } from '@playwright/test'
import type {} from '../../src/workbench/runtime/contracts'
import { launchOffline } from './offline'

test('only selected text reaches chat and native creation receives drafts, answers and images without submission', async ({}, info) => {
  test.setTimeout(60000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const app = await launchOffline({
    executablePath,
    args: ['--user-data-dir=' + info.outputPath('profile'), ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
  })
  try {
    await app.firstWindow()
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setContentSize(1568, 986)
      const calls: unknown[] = []
      Reflect.set(globalThis, 'dialogueCalls', calls)
      globalThis.fetch = async (url, init) => {
        if (url === 'https://vip.aittco.com/v1/models') return Response.json({ data: [
          { id: 'gpt-6-astra' }, { id: 'gpt-image-2' }, { id: 'MiniMax-H3' },
        ] })
        if (url !== 'https://vip.aittco.com/v1/responses') {
          calls.push(String(url))
          throw Error('unexpected request')
        }
        calls.push(JSON.parse(String(init?.body)).input)
        return Response.json({ output: [{ type: 'message', role: 'assistant', content: [
          { type: 'output_text', text: '晨雾中的茶山' },
        ] }] })
      }
    })
    const page = await app.firstWindow()
    await page.route(/^https?:/, route => route.abort())
    await expect(page.locator('[data-wb="frame"]')).toBeVisible()
    await page.evaluate(() => window.workbench!.connect('offline-workbench-1234'))
    await page.reload()
    const calls = () => app.evaluate(() => Reflect.get(globalThis, 'dialogueCalls'))
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const file = page.getByLabel('选择对话附件')
    const draft = page.getByLabel('任务输入')
    await expect(button('添加附件')).toBeVisible()
    await draft.fill('提炼主题')
    await file.setInputFiles({ name: 'brief.md', mimeType: 'text/markdown', buffer: Buffer.from('备注\n春茶\n尾注') })
    const preview = page.getByLabel('附件正文')
    await button('全选正文').click()
    await expect(button('加入选段到草稿')).toBeEnabled()
    await preview.click()
    await preview.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(3,5))
    await preview.press('Shift')
    await expect.poll(() => preview.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart,el.selectionEnd))).toBe('春茶')
    await button('加入选段到草稿').click()
    await expect(draft).toHaveValue('提炼主题\n春茶')
    expect(await calls()).toEqual([])
    await expect(page.locator('[data-wb="model"]')).toContainText('GPT-6 Astra')
    await draft.press('Enter')
    await expect(button('回复转图片')).toBeVisible()
    await page.screenshot({path:info.outputPath('native-dialog.png')})
    await button('回复转图片').click()
    await expect(page.getByLabel('图片提示词', { exact: true })).toHaveValue('晨雾中的茶山')
    const back = () => button('← 返回工作台').click()
    await back()
    await draft.fill('缓慢拉远')
    await button('更多选项').click()
    await button('草稿转视频').click()
    const video = page.getByLabel('视频提示词', { exact: true })
    await expect(video).toHaveValue('缓慢拉远')
    await back()
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 1280
      canvas.height = 720
      canvas.getContext('2d')!.fillRect(0, 0, canvas.width, canvas.height)
      return canvas.toDataURL().split(',')[1]
    })
    await file.setInputFiles({ name: 'tea.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
    await button('用作视频首帧').click()
    await expect(page.getByAltText('视频首帧', { exact: true })).toBeVisible()
    await expect(video).toHaveValue('缓慢拉远')
    await back()
    await expect(draft).toHaveValue('缓慢拉远')
    expect(await calls()).toEqual([[{ role: 'user', content: '提炼主题\n春茶' }]])
  } finally { await app.close() }
})
