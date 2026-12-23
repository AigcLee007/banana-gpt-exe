import { _electron, expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type {} from '../../src/workbench/runtime/contracts'

test('desktop key verification uses a fixed endpoint, masks storage and revokes old runs', async ({}, info) => {
  test.setTimeout(60000)
  const profile = info.outputPath('connection-profile')
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const app = await _electron.launch({
    executablePath,
    args: ['--user-data-dir=' + profile, ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
  })
  try {
    // Install the offline gateway before the first credential operation.
    await app.evaluate(() => {
      globalThis.fetch = async (url, init) => {
        if (url !== 'https://vip.aittco.com/v1/models' || init?.redirect !== 'error') throw Error('unexpected')
        if (new Headers(init.headers).get('Authorization') !== 'Bearer offline-credential-1234') {
          return new Response('private rejected body', { status: 401 })
        }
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
    await key.fill('offline-invalid')
    await save.click()
    await expect(page.getByRole('alert')).toContainText('密钥无效')
    await expect(key).toHaveValue('')
    const secret = 'offline-credential-1234'
    await key.fill(secret)
    await save.click()
    await expect(page.getByText(/网关返回 2 个模型/)).toBeVisible()
    await expect(key).toHaveValue('')
    const status = await page.evaluate(() => window.workbench!.connectionStatus())
    expect(status?.mask).toBe('••••1234')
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
    await expect(page.getByText('已移除工作台密钥')).toBeVisible()
    expect(await page.evaluate(() => window.workbench!.connectionStatus())).toBeNull()
    await page.getByRole('button', { name: '关闭', exact: true }).click()
    await expect(draft).toHaveValue('')
    expect(await page.evaluate((run) => window.workbench!.replay(run, 0), id)).toEqual([])
  } finally {
    await app.close()
  }
})
