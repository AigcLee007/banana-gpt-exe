import { test, expect } from '@playwright/test'
import { launchOffline } from './offline'
import type {} from '../../src/workbench/runtime/contracts'

test('P07 draft, local consent, pause and takeover stay separate', async ({}, info) => {
  test.skip(process.platform !== 'win32' || process.arch !== 'x64')
  test.setTimeout(100000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const app = await launchOffline({
    executablePath,
    args: ['--user-data-dir=' + info.outputPath('desktop'), ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
  })
  try {
    await app.evaluate(() => {
      const calls: string[] = []
      Reflect.set(globalThis, 'desktopCalls', calls)
      globalThis.fetch = async (url, init) => {
        const path = new URL(String(url)).pathname
        if (path === '/v1/models') return Response.json({ data: [{ id: 'gpt-6-astra' }] })
        calls.push(path)
        if (path !== '/v1/responses' || !String(init?.body).includes('写一句春茶标题')) throw Error()
        return Response.json({ output: [{ type: 'message', role: 'assistant',
          content: [{ type: 'output_text', text: JSON.stringify({ text: '春茶上市', click: true }) }] }] })
      }
    })
    const page = await app.firstWindow()
    page.setDefaultTimeout(20000)
    const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
    const calls = () => app.evaluate(() => Reflect.get(globalThis, 'desktopCalls'))
    await expect(page.locator('[data-wb="frame"]')).toBeVisible()
    await page.evaluate(() => window.workbench!.connect('offline-test-1234'))
    await page.reload()
    await page.locator('[data-wb="model"]').click()
    await button('GPT-6 Astra').click()
    await button('电脑操作').click()
    const dialog = page.getByRole('dialog', { name: '电脑操作' })
    const text = dialog.getByLabel('待输入文字')
    await text.fill('密码')
    await expect(button('打开授权窗口')).toBeDisabled()
    await dialog.getByLabel('操作要求').fill('写一句春茶标题')
    expect(await calls()).toEqual([])
    await button('确认调用模型拟定操作').click()
    await expect(text).toHaveValue('春茶上市')
    await expect(dialog.getByRole('checkbox')).toBeChecked()
    await expect(button('暂停操作')).toHaveCount(0)
    await button('打开授权窗口').click()
    await page.waitForTimeout(3500)
    await button('暂停操作').click()
    await expect(dialog.getByRole('status')).toContainText('已暂停', { timeout: 12000 })
    await button('停止并接管').click()
    await expect(dialog.getByRole('status')).toContainText('已停止')
    await button('停止并关闭').click()
    await button('电脑操作').click()
    await expect(text).toHaveValue('')
    expect(await calls()).toEqual(['/v1/responses'])
  } finally {
    await app.close()
  }
})
