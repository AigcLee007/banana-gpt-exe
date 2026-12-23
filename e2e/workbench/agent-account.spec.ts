import { _electron, expect, test } from '@playwright/test'
import type {} from '../../src/workbench/runtime/contracts'

test('classic Agent uses only the selected workbench login for text, history and stop', async ({}, info) => {
  test.setTimeout(60000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const app = await _electron.launch({
    executablePath, args: ['--user-data-dir=' + info.outputPath('agent-profile'), ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
  })
  try {
    await app.evaluate(() => {
      const calls: string[] = []
      Reflect.set(globalThis, 'agentCalls', calls)
      globalThis.fetch = async (url, init) => {
        const auth = new Headers(init?.headers).get('Authorization')
        if (url === 'https://vip.aittco.com/v1/models') return Response.json({ data: [{ id: 'gpt-6-astra' }] })
        if (url !== 'https://vip.aittco.com/v1/responses' || auth !== 'Bearer offline-agent-1111') throw Error('unexpected')
        const body = JSON.parse(String(init?.body))
        if (body.tools || body.model !== 'gpt-6-astra') throw Error('unexpected tools or model')
        calls.push(body.input.map((item: {content:string}) => item.content).join('|'))
        if (calls.length === 3) return new Promise<Response>((_, reject) => {
          init!.signal!.addEventListener('abort', () => { calls.push('cancelled'); reject(Error('aborted')) })
        })
        return Response.json({ output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: `离线答复${calls.length}` }] }] })
      }
    })
    const page = await app.firstWindow()
    await page.route(/^https?:/, route => route.abort())
    const open = page.locator('[data-wb="nav"],[data-wb="top"]').getByRole('button', { name: '打开经典 Agent' })
    await expect(open).toBeVisible()
    await page.evaluate(() => window.workbench!.connect('offline-agent-1111'))
    await open.click()
    const billing = page.locator('[data-agent-billing]')
    await billing.getByRole('checkbox').check({ timeout: 6000 })
    await expect(billing).toContainText('1111')
    const model = billing.getByRole('combobox')
    await model.selectOption('gpt-6.1-sol')
    await expect(billing).toContainText('模型已变更')
    await model.selectOption('gpt-6-astra')
    const prompt = page.locator('[data-input-bar] [contenteditable=true]').first()
    const send = page.getByRole('button', { name: '发送文本', exact: true }).first()
    const calls = () => app.evaluate(() => Reflect.get(globalThis, 'agentCalls'))
    for (const n of [1, 2, 3]) {
      await prompt.fill(`问题${n}`)
      await send.click({ timeout: 5000 })
      if (n < 3) await expect(page.getByText(`离线答复${n}`, { exact: true }).first()).toBeVisible()
      if (n === 2) {
        await expect(page.locator('[data-agent-header-title]')).toHaveCount(0)
        await expect(page.locator('[data-input-bar]')).not.toContainText('图片尺寸')
        await expect(page.getByText('Agent 已回复', { exact: true })).toHaveCount(0)
        await page.screenshot({path: info.outputPath('agent-text.png')})
      }
    }
    await expect.poll(calls).toEqual(['问题1', '问题1|离线答复1|问题2', '问题1|离线答复1|问题2|离线答复2|问题3'])
    await page.getByRole('button', { name: '停止生成', exact: true }).first().click()
    await expect.poll(calls).toContain('cancelled')
    await page.evaluate(() => window.workbench!.connect('offline-agent-2222'))
    await prompt.fill('不可串号')
    await send.click()
    await expect(page.getByText(/工作台连接已变更/).first()).toBeVisible()
    expect(await calls()).toHaveLength(4)
    expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('offline-agent-')
  } finally { await app.close() }
})
