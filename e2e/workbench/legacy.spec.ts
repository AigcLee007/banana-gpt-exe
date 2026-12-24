import { launchOffline } from './offline'
import { expect, test } from '@playwright/test'
import type {} from '../../src/workbench/runtime/contracts'

test('reuse the current site profile only by explicit request and keep historical video credentials intact', async ({}, info) => {
  test.setTimeout(60000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const profile = info.outputPath('legacy-profile')
  const app = await launchOffline({
    executablePath,
    args: ['--user-data-dir=' + profile, ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
  })
  try {
    await app.evaluate(() => {
      let queries = 0
      globalThis.fetch = async (url, init) => {
        if (
          url === 'https://vip.aittco.com/v1/videos/remote-ok' &&
          init?.method === 'GET' &&
          init.redirect === 'error' &&
          new Headers(init.headers).get('Authorization') === 'Bearer offline-existing-key'
        ) {
          if (++queries > 1) return new Response('offline-expired', { status: 401 })
          return Response.json({
            status: 'in_progress',
            progress: 42,
            error: 'offline-hidden',
          })
        }
        if (url !== 'https://vip.aittco.com/v1/models' || init?.redirect !== 'error')
          throw Error('unexpected')
        if (new Headers(init.headers).get('Authorization') !== 'Bearer offline-existing-key') {
          return new Response(null, { status: 401 })
        }
        return Response.json({ data: [{ id: 'fixture' }] })
      }
    })
    const page = await app.firstWindow()
    await page.route(/^https?:/, (route) => route.abort())
    const open = page.getByRole('button', { name: '工作台连接' })
    await expect(open).toBeVisible()
    await page.evaluate(() => {
      const settings = {
        baseUrl: 'https://vip.aittco.com',
        apiKey: 'offline-existing-key',
        activeProfileId: 'old',
      }
      localStorage.setItem(
        'gpt-image-playground',
        JSON.stringify({
          version: 2,
          state: {
            appMode: 'gallery',
            settings: {
              ...settings,
              profiles: [
                {
                  ...settings,
                  id: 'old',
                  name: '测试配置',
                  provider: 'openai',
                },
              ],
            },
            dismissedCodexCliPrompts: [settings.baseUrl + '\n' + settings.apiKey],
          },
        }),
      )
    })
    await page.reload()
    await expect(open).toBeVisible()
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('gpt-image-playground')
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction('videoTasks', 'readwrite')
          tx.objectStore('videoTasks').put({
            id: 'legacy-task',
            adapter: 'h3',
            createdAt: 1798000000000,
            status: 'running',
            remoteTaskId: 'remote-test',
            apiProfile: {
              profileId: 'old',
              apiKey: 'offline-previous-key',
              baseUrl: 'https://vip.aittco.com',
            },
          })
          tx.objectStore('videoTasks').put({
            id: 'matched',
            adapter: 'h3',
            createdAt: 1798001000000,
            status: 'running',
            remoteTaskId: 'remote-ok',
            apiProfile: {
              profileId: 'old',
              apiKey: 'offline-existing-key',
              baseUrl: 'https://vip.aittco.com',
            },
          })
          tx.oncomplete = () => resolve()
          tx.onabort = () => reject(tx.error)
        })
      } finally {
        db.close()
      }
    })
    await open.click()
    await expect(page.getByRole('button', { name: '使用当前本站配置' })).toBeVisible()
    await page.getByText('检查旧版数据').click()
    await expect(page.getByText(/2 个视频任务.*2 个仍在处理/)).toBeVisible()
    await expect(page.getByText(/启动时.*1 个本站配置/)).toBeVisible()
    expect(await page.evaluate(() => window.workbench!.connectionStatus())).toBeNull()
    const reuse = page.getByRole('button', { name: '使用当前本站配置' })
    await reuse.click()
    await expect(page.getByText(/网关返回 1 个模型/)).toBeVisible({ timeout: 15000 })
    const query = page.getByRole('button', { name: '查询 H3 进度' })
    await query.click()
    await expect(page.getByText('生成中 · 42%')).toBeVisible()
    await page.getByText('生成中 · 42%').scrollIntoViewIfNeeded()
    await page.screenshot({ path: info.outputPath('progress.png') })
    await query.click()
    await expect(page.getByText(/授权失效或权限不足/)).toBeVisible()
    await expect(page.getByRole('dialog')).not.toContainText('offline-')
    await page.getByLabel('H3 视频任务').selectOption('legacy-task')
    await query.click()
    await expect(page.getByText(/当前密钥与任务不匹配/)).toBeVisible()
    await page.screenshot({ path: info.outputPath('h3.png') })
    const principal = await page.evaluate(async () => {
      const id = crypto.randomUUID()
      await window.workbench!.start({
        profileId: 'local',
        projectId: 'virtual',
        threadId: 'diagnostics',
        modelId: 'local-check',
        mode: 'chat',
        permission: 'readOnly',
        input: '',
        runId: id,
      })
      await window.workbench!.stop(id)
      return id
    })
    await reuse.click()
    await expect(page.getByText('已重新验证，保留当前任务和草稿。')).toBeVisible()
    expect(await page.evaluate((id) => window.workbench!.replay(id, 0), principal)).toHaveLength(2)
    await expect(page.getByRole('dialog')).not.toContainText('offline-')
    await page.screenshot({ path: info.outputPath('legacy.png') })
    await page.getByRole('button', { name: '断开并移除密钥' }).click()
    await expect(page.getByText('已移除工作台密钥')).toBeVisible()
    expect(
      await page.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve) => {
          const request = indexedDB.open('gpt-image-playground')
          request.onsuccess = () => resolve(request.result)
        })
        try {
          const video = await new Promise<boolean>((resolve) => {
            const req = db.transaction('videoTasks').objectStore('videoTasks').get('legacy-task')
            req.onsuccess = () =>
              resolve(
                req.result.apiProfile.apiKey === 'offline-previous-key' &&
                  req.result.remoteTaskId === 'remote-test',
              )
          })
          const { state } = JSON.parse(localStorage.getItem('gpt-image-playground')!)
          return {
            video,
            settings: state.settings.apiKey === 'offline-existing-key',
            dismissals: state.dismissedCodexCliPrompts.length,
          }
        } finally {
          db.close()
        }
      }),
    ).toEqual({ video: true, settings: true, dismissals: 0 })
  } finally {
    await app.close()
  }
})
