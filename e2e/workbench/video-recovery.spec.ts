import { launchOffline } from './offline'
import { expect, test } from '@playwright/test'

for (const mode of ['legacy', 'encrypted', 'reauthorize', 'interrupted', 'receipt'])
  test(`video workspace recovers a queued H3 job without resubmitting (${mode})`, async ({}, info) => {
    const encrypted = mode !== 'legacy'
    const paused = mode === 'reauthorize'
    const receipt = mode === 'receipt'
    const interrupted = mode === 'interrupted' || receipt
    test.setTimeout(90000)
    const executablePath = process.env.WORKBENCH_PACKED_EXE
    const profile = info.outputPath('h3-video-profile')
    const app = await launchOffline({
      executablePath,
      args: ['--user-data-dir=' + profile, ...(executablePath ? [] : ['.'])],
      env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
    })
    try {
      // The first connectionStatus call captures fetch before the page is visible.
      // Abort the test if that connection already exists in this fresh profile.
      await app.evaluate(({ app }) => {
        const fs = process.getBuiltinModule('fs')
        const path = process.getBuiltinModule('path')
        if (fs.existsSync(path.join(app.getPath('userData'), 'workbench', 'credentials.sqlite')))
          throw Error('Video fixture initialized after the connection')
        globalThis.fetch = (url, init) => {
          const handler = Reflect.get(globalThis, 'videoFixtureFetch')
          if (!handler) throw Error('Video fixture not ready')
          return handler(url, init)
        }
      })
      const page = await app.firstWindow()
      await page.route(/^https?:/, (route) => route.abort())
      const open = page.getByRole('button', { name: '视频创作', exact: true }).first()
      await expect(open).toBeVisible()
      // Two 64x48 blue frames encoded locally with libvpx-vp9. No GPU capture required.
      const bytes = Array.from(
        Buffer.from(
          'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAINEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEnTbuMU6uEHFO7a1OsggH37AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjEuMS4xMDBXQYxMYXZmNjEuMS4xMDBEiYhAj0AAAAAAABZUrmvMrgEAAAAAAABD14EBc8WIeK1kIxhQlnycgQAitZyDdW5kiIEAhoVWX1ZQOYOBASPjg4QdzWUA4JSwgUC6gTCagQJVsIhVt4ECVbiBAhJUw2f+c3OfY8CAZ8iZRaOHRU5DT0RFUkSHjExhdmY2MS4xLjEwMHNz2WPAi2PFiHitZCMYUJZ8Z8ikRaOHRU5DT0RFUkSHl0xhdmM2MS4zLjEwMCBsaWJ2cHgtdnA5Z8ihRaOIRFVSQVRJT05Eh5MwMDowMDowMS4wMDAwMDAwMDAAH0O2dcjngQCjroEAAICCSYNCAAPwAvYAOCQcGEoAADBgAAATv//7/TgAEf////qx1n////5BiACjk4EB9ACGAECSnABQAAADIAAAVHAcU7trkbuPs4EAt4r3gQHxggGq8IED',
          'base64',
        ),
      )
      await page.evaluate(
        async ({ paused, interrupted }) => {
          const db = await new Promise<IDBDatabase>((resolve, reject) => {
            const req = indexedDB.open('gpt-image-playground')
            req.onsuccess = () => resolve(req.result)
            req.onerror = () => reject(req.error)
          })
          try {
            await new Promise<void>((resolve, reject) => {
              const tx = db.transaction('videoTasks', 'readwrite')
              tx.objectStore('videoTasks').put({
                id: 'historical',
                ...(interrupted ? {} : { remoteTaskId: 'job-1' }),
                adapter: 'h3',
                model: 'MiniMax-H3',
                status: 'queued',
                prompt: 'Local video fixture',
                mode: 't2v',
                createdAt: Date.now(),
                finishedAt: null,
                error: null,
                params: { duration: 6, resolution: '720p', aspectRatio: '16:9' },
                inputs: { refImageIds: [], refAudioIds: [], refVideoIds: [] },
                apiProfileId: 'original',
                apiProfile: {
                  apiKey: paused || interrupted ? '' : 'test-video-only',
                  ...(paused ? { needsH3Auth: true } : {}),
                  profileId: 'original',
                  baseUrl: 'https://vip.aittco.com',
                  apiProxy: false,
                },
              })
              if (interrupted) {
                const store = tx.objectStore('videoTasks')
                const request = store.get('historical')
                request.onsuccess = () =>
                  store.put({ ...request.result, id: 'existing', remoteTaskId: 'taken', status: 'canceled' })
              }
              tx.oncomplete = () => resolve()
              tx.onabort = () => reject(tx.error)
            })
          } finally {
            db.close()
          }
        },
        { paused, interrupted },
      )
      expect(bytes.length).toBeGreaterThan(50)
      await app.evaluate((_, data) => {
        const calls: string[] = []
        Object.assign(globalThis, { videoFixtureCalls: calls })
        const handler: typeof fetch = async (url, init) => {
          calls.push(String(init?.method) + ' ' + url)
          if (init?.method === 'POST' && url === 'https://vip.aittco.com/v1/videos' &&
              new Headers(init.headers).get('Authorization') === 'Bearer test-video-only' &&
              init.body instanceof FormData && init.body.get('reference_image') instanceof Blob &&
              (init.body.get('reference_image') as Blob).size === 3) {
            return Response.json({id:'job-1',status:'queued'})
          }
          if (
            init?.method !== 'GET' ||
            new Headers(init.headers).get('Authorization') !== 'Bearer test-video-only'
          )
            throw Error('unexpected request')
          if (url === 'https://vip.aittco.com/v1/models') return Response.json({ data: [] })
          if (url === 'https://vip.aittco.com/v1/videos/taken')
            return Response.json({ id: 'taken', status: 'completed' })
          if (url === 'https://vip.aittco.com/v1/videos/wrong')
            return Response.json({ id: 'other', status: 'completed' })
          if (url === 'https://vip.aittco.com/v1/videos/job-1')
            return Response.json({ id: 'job-1', status: 'completed' })
          if (url === 'https://vip.aittco.com/v1/videos/job-1/content')
            return new Response(new Uint8Array(data))
          throw Error('unexpected URL')
        }
        Reflect.set(globalThis, 'videoFixtureFetch', handler)
      }, bytes)
      if (interrupted) {
        await page.evaluate(() => window.workbench!.connect('test-video-only'))
        if (receipt) {
          expect(await app.evaluate(() => Reflect.get(globalThis, 'videoFixtureCalls'))).toEqual(['GET https://vip.aittco.com/v1/models'])
          const result = await page.evaluate(async () => {
            const task = {
              localId:'historical', profileId:'original', apiKey:'test-video-only',
              payload:{model:'MiniMax-H3',prompt:'Local video fixture',seconds:6,metadata:{resolution:'720P',ratio:'16:9'}},
              files:[{field:'reference_image',name:'test.png',mime:'image/png',bytes:new Uint8Array([1,2,3])}],
            }
            const accepted = await window.workbench!.submitH3(task)
            const duplicate = await window.workbench!.submitH3(task).catch(error => String(error))
            return {accepted,duplicate}
          })
          expect(result.accepted).toEqual({remoteTaskId:'job-1',status:'queued'})
          expect(result.duplicate).toContain('H3_RESULT_UNKNOWN')
        }
        await page.reload()
        await expect(open).toBeVisible()
      } else if (encrypted) {
        await page.getByRole('button', { name: '工作台连接' }).click()
        await page.getByLabel('本站 API Key').fill('test-video-only')
        await page.getByRole('button', { name: '验证并保存' }).click()
        await expect(page.getByText(/系统加密存储/)).toBeVisible({ timeout: 15000 })
        await page.getByRole('button', { name: '检查旧版数据' }).click()
        if (paused) {
          await page.getByRole('button', { name: '重新授权此任务' }).click()
          await expect(page.getByText(/任务已重新授权/)).toBeVisible()
          await page.screenshot({ path: info.outputPath('reauthorized.png') })
        } else {
          // Interrupt the first encrypted write before commit. The next attempt must read the old record.
          await page.evaluate(() => {
            const put = IDBObjectStore.prototype.put
            IDBObjectStore.prototype.put = function (value, key) {
              const request = put.call(this, value, key)
              if (this.name === 'videoTasks' && value.apiProfile?.sealedH3) {
                IDBObjectStore.prototype.put = put
                this.transaction.abort()
              }
              return request
            }
          })
          await page.getByRole('button', { name: '加密此任务密钥' }).click()
          await expect(page.getByText(/加密未完成/)).toBeVisible()
          await page.reload()
          await page.getByRole('button', { name: '工作台连接' }).click()
          await page.getByRole('button', { name: '检查旧版数据' }).click()
          await expect(page.getByText(/1 个视频任务保存了明文密钥/)).toBeVisible()
          await page.getByRole('button', { name: '加密此任务密钥' }).click()
          await expect(page.getByText(/已加密此任务密钥/)).toBeVisible()
          await expect(page.getByText(/0 个视频任务保存了明文密钥/)).toBeVisible()
          await expect(page.getByRole('button', { name: '加密此任务密钥' })).toHaveCount(0)
          await page.screenshot({ path: info.outputPath('encrypted.png') })
        }
        await page.getByRole('button', { name: '断开并移除密钥' }).click()
        await expect(page.getByText('已移除工作台密钥')).toBeVisible()
        await page.reload()
        await expect(open).toBeVisible()
        expect(
          await page.evaluate(async () => {
            const db = await new Promise<IDBDatabase>((resolve) => {
              const req = indexedDB.open('gpt-image-playground')
              req.onsuccess = () => resolve(req.result)
            })
            try {
              return await new Promise<boolean>((resolve) => {
                const req = db.transaction('videoTasks').objectStore('videoTasks').get('historical')
                req.onsuccess = () =>
                  resolve(
                    req.result.apiProfile.apiKey === '' &&
                      req.result.apiProfile.sealedH3.startsWith('v1:') &&
                      !JSON.stringify(req.result).includes('test-video-only'),
                  )
              })
            } finally {
              db.close()
            }
          }),
        ).toBe(true)
      }
      await open.click()
      await page.getByRole('button', { name: '经典视频编辑器' }).click()
      await expect(page.locator('[data-video-workspace]')).toBeVisible()
      if (interrupted) {
        const card = page.locator('[data-video-task="historical"]')
        await expect(card.getByRole('status')).toHaveText('提交结果待确认')
        await card.getByRole('button', { name: '查看视频任务' }).click()
        const input = page.getByLabel('本站视频任务 ID')
        const link = page.getByRole('button', { name: '核对并继续跟踪' })
        await expect(input).toBeVisible()
        await expect(input).toHaveValue(receipt ? 'job-1' : '')
        const dialog = page.getByRole('dialog', { name: '视频详情' })
        await expect(dialog).toHaveCSS('background-color', /^rgb\(/)
        await page.screenshot({ path: info.outputPath('interrupted.png') })
        await input.fill('wrong')
        await link.click()
        await expect(page.getByText(/未能关联任务/)).toBeVisible()
        await input.fill('taken')
        await link.click()
        await expect(page.getByText(/该 ID 已关联/)).toBeVisible()
        await input.fill('job-1')
        await link.click()
        await expect(input).toHaveCount(0)
      }
      const result = () =>
        page.evaluate(async () => {
          const db = await new Promise<IDBDatabase>((resolve) => {
            const req = indexedDB.open('gpt-image-playground')
            req.onsuccess = () => resolve(req.result)
          })
          const read = (store: string, id: string) =>
            new Promise<any>((resolve) => {
              const req = db.transaction(store).objectStore(store).get(id)
              req.onsuccess = () => resolve(req.result)
            })
          try {
            const task = await read('videoTasks', 'historical')
            if (task.status === 'done' && task.apiProfile?.sealedH3) return 'retained task secret'
            if (!task.outputVideoId) return task.status
            const media = await read('media', task.outputVideoId)
            return [
              task.status,
              task.progress,
              media.mime,
              media.blob.size,
              media.filename,
              media.width,
              media.height,
            ]
          } finally {
            db.close()
          }
        })
      const expected = ['done', 100, 'video/webm', bytes.length, 'video.webm', 64, 48]
      await expect.poll(result, { timeout: 30000 }).toEqual(expected)
      await page.reload()
      await expect(open).toBeVisible()
      await open.click()
      await page.getByRole('button', { name: '经典视频编辑器' }).click()
      await expect(page.locator('[data-video-workspace]')).toBeVisible()
      expect(await result()).toEqual(expected)
      // Account validation and each signed-in workspace mount query the model
      // catalogue. Check these separately so asynchronous menu loading cannot
      // mask a duplicated video submission, poll or download.
      const catalog = 'GET https://vip.aittco.com/v1/models'
      const recorded = () => app.evaluate(() => Reflect.get(globalThis, 'videoFixtureCalls') as string[])
      await expect.poll(async () => (await recorded()).filter(c => c === catalog).length)
        .toBe(!encrypted ? 0 : paused ? 2 : 3)
      expect((await recorded()).filter(c => c !== catalog)).toEqual([
        ...(receipt ? ['POST https://vip.aittco.com/v1/videos'] : []),
        ...(interrupted
          ? ['GET https://vip.aittco.com/v1/videos/wrong', 'GET https://vip.aittco.com/v1/videos/taken']
          : []),
        ...(paused || interrupted ? ['GET https://vip.aittco.com/v1/videos/job-1'] : []),
        'GET https://vip.aittco.com/v1/videos/job-1',
        'GET https://vip.aittco.com/v1/videos/job-1/content',
      ])
    } finally {
      await app.close()
    }
  })
