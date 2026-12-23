import { _electron, expect, test } from '@playwright/test'

test('video workspace recovers a queued H3 job and saves its media without resubmitting', async ({}, info) => {
  test.setTimeout(90000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const profile = info.outputPath('h3-video-profile')
  const app = await _electron.launch({
    executablePath,
    args: ['--user-data-dir=' + profile, ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
  })
  try {
    const page = await app.firstWindow()
    await page.route(/^https?:/, (route) => route.abort())
    const open = page.getByRole('button', { name: '视频创作', exact: true }).first()
    await expect(open).toBeVisible()
    // Two 64x48 blue frames encoded locally with libvpx-vp9. No GPU capture required.
    const bytes = Array.from(Buffer.from('GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAINEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEnTbuMU6uEHFO7a1OsggH37AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjEuMS4xMDBXQYxMYXZmNjEuMS4xMDBEiYhAj0AAAAAAABZUrmvMrgEAAAAAAABD14EBc8WIeK1kIxhQlnycgQAitZyDdW5kiIEAhoVWX1ZQOYOBASPjg4QdzWUA4JSwgUC6gTCagQJVsIhVt4ECVbiBAhJUw2f+c3OfY8CAZ8iZRaOHRU5DT0RFUkSHjExhdmY2MS4xLjEwMHNz2WPAi2PFiHitZCMYUJZ8Z8ikRaOHRU5DT0RFUkSHl0xhdmM2MS4zLjEwMCBsaWJ2cHgtdnA5Z8ihRaOIRFVSQVRJT05Eh5MwMDowMDowMS4wMDAwMDAwMDAAH0O2dcjngQCjroEAAICCSYNCAAPwAvYAOCQcGEoAADBgAAATv//7/TgAEf////qx1n////5BiACjk4EB9ACGAECSnABQAAADIAAAVHAcU7trkbuPs4EAt4r3gQHxggGq8IED', 'base64'))
    await page.evaluate(async () => {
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
            remoteTaskId: 'job-1',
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
              apiKey: 'test-video-only',
              profileId: 'original',
              baseUrl: 'https://vip.aittco.com',
              apiProxy: false,
            },
          })
          tx.oncomplete = () => resolve()
          tx.onabort = () => reject(tx.error)
        })
      } finally {
        db.close()
      }
    })
    expect(bytes.length).toBeGreaterThan(50)
    await app.evaluate((_, data) => {
      const calls: string[] = []
      Object.assign(globalThis, { videoFixtureCalls: calls })
      globalThis.fetch = async (url, init) => {
        calls.push(String(init?.method) + ' ' + url)
        if (
          init?.method !== 'GET' ||
          new Headers(init.headers).get('Authorization') !== 'Bearer test-video-only'
        )
          throw Error('unexpected request')
        if (url === 'https://vip.aittco.com/v1/videos/job-1')
          return Response.json({ id: 'job-1', status: 'completed' })
        if (url === 'https://vip.aittco.com/v1/videos/job-1/content')
          return new Response(new Uint8Array(data))
        throw Error('unexpected URL')
      }
    }, bytes)
    await open.click()
    await expect(page.locator('[data-video-workspace]')).toBeVisible()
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
    await expect(page.locator('[data-video-workspace]')).toBeVisible()
    expect(await result()).toEqual(expected)
    const calls = await app.evaluate(() => Reflect.get(globalThis, 'videoFixtureCalls'))
    expect(calls).toEqual([
      'GET https://vip.aittco.com/v1/videos/job-1',
      'GET https://vip.aittco.com/v1/videos/job-1/content',
    ])
  } finally {
    await app.close()
  }
})
