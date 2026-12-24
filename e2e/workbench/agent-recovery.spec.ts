import { launchOffline } from './offline'
import { expect, test, type ElectronApplication } from '@playwright/test'
import type {} from '../../src/workbench/runtime/contracts'

async function mockGateway(app: ElectronApplication) {
  await app.evaluate(() => {
    const calls: string[] = []
    Reflect.set(globalThis, 'requests', calls)
    globalThis.fetch = async (url, init) => {
      if (url === 'https://vip.aittco.com/v1/models') return Response.json({ data: [{ id: 'gpt-6-astra' }] })
      if (url !== 'https://vip.aittco.com/v1/responses') throw Error('unexpected URL')
      const { input } = JSON.parse(String(init?.body))
      calls.push(input.map((item: { content: string }) => item.content).join('|'))
      const prompt = input.at(-1).content
      if (prompt === '重载前' || prompt === '退出前') {
        return new Response(new ReadableStream({
          start(controller) {
            if (prompt === '重载前') {
              const delta = { type: 'response.output_text.delta', delta: '未完成的文字' }
              controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(delta)}\n\n`))
            }
            init!.signal!.addEventListener('abort', () => calls.push('cancelled'), { once: true })
          },
        }), { headers: { 'Content-Type': 'text/event-stream' } })
      }
      return Response.json({ output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: `${prompt}答复` }] }] })
    }
  })
}

test('classic Agent restores interrupted text after reload and restart without replay', async ({}, info) => {
  test.setTimeout(80000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  for (const restart of [false, true]) {
    const app = await launchOffline({
      executablePath, args: ['--user-data-dir=' + info.outputPath('profile'), ...(executablePath ? [] : ['.'])],
      env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
    })
    try {
      await mockGateway(app)
      const page = await app.firstWindow()
      await page.route(/^https?:/, route => route.abort())
      const open = page.locator('[data-wb="nav"],[data-wb="top"]').getByRole('button', { name: '打开经典 Agent' })
      const billing = page.locator('[data-agent-billing]')
      const checkbox = billing.getByRole('checkbox')
      const prompt = page.locator('[data-input-bar] [contenteditable=true]').first()
      const send = page.getByRole('button', { name: '发送文本', exact: true }).first()
      const calls = () => app.evaluate(() => Reflect.get(globalThis, 'requests'))
      const history = () => page.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const req = indexedDB.open('gpt-image-playground')
          req.onsuccess = () => resolve(req.result)
          req.onerror = () => reject(req.error)
        })
        try {
          return await new Promise<string>((resolve, reject) => {
            const req = db.transaction('agentConversations').objectStore('agentConversations').getAll()
            req.onsuccess = () => resolve(JSON.stringify(req.result))
            req.onerror = () => reject(req.error)
          })
        } finally { db.close() }
      })
      const first = ['首问', '首问|首问答复|重载前', 'cancelled']
      if (!restart) {
        await expect(open).toBeVisible()
        await page.evaluate(() => window.workbench!.connect('offline-agent-1111'))
        await open.click()
        await checkbox.check()
        await prompt.fill('首问')
        await send.click()
        await expect(page.getByText('首问答复', { exact: true }).first()).toBeVisible()
        await prompt.fill('重载前')
        await send.click()
        await expect.poll(history).toContain('未完成的文字')
        await page.reload()
        await expect.poll(calls).toEqual(first)
      }
      await open.click({ timeout: 8000 })
      await expect(page.getByText('首问答复', { exact: true }).first()).toBeVisible()
      await expect(page.getByText('未完成的文字', { exact: true }).first()).toBeVisible()
      const notices = page.getByText(/上次请求已中断，未自动重发/)
      await expect(notices).toHaveCount(restart ? 2 : 1)
      await expect(checkbox).not.toBeChecked()
      await expect(billing).toContainText('请重新选择工作台账户')
      await prompt.fill(restart ? '重启后' : '重载后')
      await expect(send).toBeDisabled()
      await prompt.press('Enter')
      await page.getByRole('button', { name: '滚动到底部', exact: true }).click({ timeout: 5000 })
      await expect.poll(() => notices.last().evaluate(node => {
        const rect = node.getBoundingClientRect()
        return rect.top >= 0 && rect.bottom <= document.querySelector('[data-input-bar]')!.getBoundingClientRect().top
      })).toBe(true)
      await page.screenshot({path: info.outputPath(restart ? 'restart.png' : 'reload.png')})
      expect(await calls()).toEqual(restart ? [] : first)
      expect(await history()).not.toMatch(/offline-agent-|accountId|credentialRef/)
      await checkbox.check()
      await expect(billing).toContainText('1111')
      await send.click()
      const next = '首问|首问答复|重载后'
      if (restart) {
        await expect.poll(calls).toEqual([`${next}|重载后答复|重启后`])
        await expect(page.getByText('重启后答复', { exact: true }).first()).toBeVisible()
      } else {
        await expect(page.getByText('重载后答复', { exact: true }).first()).toBeVisible()
        await prompt.fill('退出前')
        await send.click()
        await expect.poll(calls).toEqual([...first, next, `${next}|重载后答复|退出前`])
        await expect.poll(history).toContain('"status":"running"')
      }
    } finally { await app.close() }
  }
})
