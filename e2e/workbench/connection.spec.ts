import { launchOffline } from './offline'
import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type {} from '../../src/workbench/runtime/contracts'

test('desktop key verification uses a fixed endpoint, masks storage and revokes old runs', async ({}, info) => {
  test.setTimeout(60000)
  const profile = info.outputPath('connection-profile')
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const app = await launchOffline({
    executablePath,
    args: ['--user-data-dir=' + profile, ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
  })
  try {
    // Install the offline gateway before the first credential operation.
    await app.evaluate(() => {
      let queries = 0
      globalThis.fetch = async (url, init) => {
        if (init?.redirect !== 'error') throw Error('unexpected')
        const auth = new Headers(init.headers).get('Authorization')
        if (auth === 'Bearer offline-slow-models') {
          return new Promise<Response>((_, reject) => {
            init.signal!.addEventListener('abort', () => reject(Error('cancelled')), { once: true })
          })
        }
        const replacement = auth === 'Bearer offline-replacement-1234'
        if (!replacement && auth !== 'Bearer offline-credential-1234') {
          return new Response('private rejected body', { status: 401 })
        }
        if (url === 'https://vip.aittco.com/v1/dashboard/billing/subscription')
          return Response.json({ hard_limit_usd: replacement ? 200 : 100 })
        if (String(url).startsWith('https://vip.aittco.com/v1/dashboard/billing/usage?'))
          return Response.json(++queries === 2 ? { error: 'private rejected body' } : { total_usage: 4321 })
        if (url !== 'https://vip.aittco.com/v1/models') throw Error('unexpected')
        return Response.json({ data: [{ id: 'mock-a' }, { id: 'mock-b' }] })
      }
    })
    const page = await app.firstWindow()
    const open = page.getByRole('button', { name: '工作台连接' })
    const draft = page.getByRole('textbox', { name: '任务输入' })
    await draft.fill('首次连接时保留草稿')
    await open.click()
    const key = page.getByLabel('本站 API Key', { exact: true })
    const save = page.getByRole('button', { name: '验证并保存' })
    const balance = page.getByRole('button', { name: /查询余额|刷新余额/ })
    await expect(balance).toHaveCount(0)
    await key.fill('offline-invalid')
    await save.click()
    await expect(page.getByRole('alert')).toContainText('密钥无效')
    await expect(key).toHaveValue('')
    const secret = 'offline-credential-1234'
    await key.fill('offline-slow-models')
    await save.click()
    const cancel = page.getByRole('button', { name: '取消连接' })
    await expect(cancel).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('alert')).toContainText('已取消连接')
    await expect(key).toHaveValue('')
    if (process.platform === 'win32') {
      // Simulate an uninitialized profile only within this isolated Electron process.
      await app.evaluate(() => {
        const fs = process.getBuiltinModule('fs/promises') as typeof import('node:fs/promises')
        const read = fs.readFile
        Reflect.set(globalThis, 'resumeStorage', () => { fs.readFile = read })
        fs.readFile = new Proxy(read, { apply(target, self, args) {
          if (String(args[0]).endsWith('\\Local State')) {
            Reflect.set(globalThis, 'waitingForStorage', true)
            return Promise.resolve('{}')
          }
          return Reflect.apply(target, self, args)
        } })
      })
      await key.fill(secret)
      await save.click()
      await expect.poll(() => app.evaluate(() => Reflect.get(globalThis, 'waitingForStorage'))).toBe(true)
      await expect(page.getByText(/首次保存可能需要几秒/)).toBeVisible()
      await cancel.click()
      await expect(page.getByRole('alert')).toContainText('已取消连接')
      await app.evaluate(() => Reflect.get(globalThis, 'resumeStorage')())
      expect(await page.evaluate(() => window.workbench!.connectionStatus())).toBeNull()
      await expect(key).toHaveValue('')
      await expect(draft).toHaveValue('首次连接时保留草稿')
    }
    await key.fill(secret)
    await save.click()
    await expect(page.getByText(/网关返回 2 个模型/)).toBeVisible({ timeout: 15000 })
    await expect(key).toHaveValue('')
    const status = await page.evaluate(() => window.workbench!.connectionStatus())
    expect(status?.mask).toBe('••••1234')
    await key.fill('unsaved-draft')
    await balance.click()
    const points = page.getByLabel('账户积分')
    await expect(points).toContainText('剩余积分710')
    await expect(points).toContainText('总积分1,250')
    await expect(points).toContainText('已用积分540')
    await expect(key).toHaveValue('unsaved-draft')
    await balance.click()
    await expect(page.getByRole('alert')).toContainText('账单格式异常')
    await expect(points).toHaveCount(0)
    await expect(page.getByRole('dialog')).not.toContainText('private rejected body')
    await page.getByRole('button', { name: '关闭', exact: true }).click()
    await expect(draft).toHaveValue('首次连接时保留草稿')
    await open.click()
    if (process.platform === 'win32') expect(status?.persistent).toBe(true)
    if (status?.persistent) {
      expect(readFileSync(join(profile, 'workbench', 'credentials.sqlite')).includes(secret)).toBe(false)
      await page.reload()
      await open.click()
      await expect(page.getByText(/••••1234/)).toBeVisible()
      await page.getByRole('button', { name: '刷新模型' }).click()
      await expect(page.getByText(/网关返回 2 个模型/)).toBeVisible()
      await page.screenshot({ path: info.outputPath('connection.png') })
    }
    expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(secret)
    await balance.click()
    await expect(points).toContainText('剩余积分710')
    await page.getByRole('dialog').screenshot({ path: info.outputPath('balance.png') })
    // Matching masks must not carry the previous account's figures across a replacement.
    await key.fill('offline-replacement-1234')
    await save.click()
    await expect(key).toBeEnabled()
    await expect(key).toHaveValue('')
    await expect(points).toHaveCount(0)
    await balance.click()
    await expect(points).toContainText('剩余积分1,960')
    await page.getByRole('button', { name: '关闭', exact: true }).click()
    const settings = page.getByRole('button', { name: '设置', exact: true })
    const savedBalance = page.getByRole('button', { name: '查询工作台账户额度' })
    await settings.click()
    await savedBalance.click()
    await expect(page.getByText('工作台账户 · 剩余积分')).toBeVisible()
    await expect(page.getByText('1960.0 💎')).toBeVisible()
    await page.getByRole('button', { name: '关闭', exact: true }).click()
    await open.click()
    const id = await page.evaluate(
      async () =>
        (
          await window.workbench!.start({
            profileId: 'local',
            projectId: 'virtual',
            threadId: 'diagnostics',
            modelId: 'local-check',
            mode: 'chat',
            permission: 'readOnly',
            input: '',
            runId: crypto.randomUUID(),
          })
        ).runId,
    )
    await page.getByRole('button', { name: '断开并移除密钥' }).click()
    await expect(points).toHaveCount(0)
    await expect(balance).toHaveCount(0)
    await expect(page.getByText('已移除工作台密钥')).toBeVisible()
    expect(await page.evaluate(() => window.workbench!.connectionStatus())).toBeNull()
    await page.getByRole('button', { name: '关闭', exact: true }).click()
    await expect(draft).toHaveValue('')
    expect(await page.evaluate((run) => window.workbench!.replay(run, 0), id)).toEqual([])
    await settings.click()
    await expect(page.getByText('1960.0 💎')).toHaveCount(0)
    await savedBalance.click()
    await expect(page.getByRole('alert')).toContainText('请先连接工作台账户')
  } finally {
    await app.close()
  }
})
