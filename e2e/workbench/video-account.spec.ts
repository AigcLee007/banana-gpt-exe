import { launchOffline } from './offline'
import { expect, test } from '@playwright/test'

test('native H3 requires an explicit account choice after key rotation', async ({}, info) => {
  test.setTimeout(90000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const app = await launchOffline({
    executablePath,
    args: ['--user-data-dir=' + info.outputPath('h3-video-profile'), ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
  })
  try {
    const page = await app.firstWindow()
    await page.route(/^https?:/, route => route.abort())
    await app.evaluate(() => {
      const calls: string[] = []
      Object.assign(globalThis, { billingFixture: calls })
      globalThis.fetch = async (url, init) => {
        const auth = new Headers(init?.headers).get('Authorization')
        const path = new URL(String(url)).pathname
        calls.push(init?.method + ' ' + path + ' ' + auth?.slice(-4))
        if (path === '/v1/models') return Response.json({data:[{id:'MiniMax-H3'}]})
        if (auth !== 'Bearer fixture-video-2222') throw Error('wrong login')
        if (path === '/v1/videos' && init?.method === 'POST' && JSON.parse(String(init.body)).prompt === 'A quiet river') {
          return Response.json({id:'new-job',status:'queued'})
        }
        if (path === '/v1/videos/new-job') return Response.json({id:'new-job',status:'in_progress',progress:40})
        throw Error('unexpected request')
      }
    })
    const calls = () => app.evaluate(() => Reflect.get(globalThis,'billingFixture') as string[])
    const connect = (key:string) => page.evaluate(value => window.workbench!.connect(value),key)
    const open = page.getByRole('button',{name:'视频创作',exact:true}).first()
    await expect(open).toBeVisible()
    await connect('fixture-video-1111')
    expect(await calls()).toEqual(['GET /v1/models 1111'])
    await open.click()
    await page.getByRole('button', { name: '经典视频编辑器' }).click()
    await page.getByRole('textbox',{name:'视频提示词'}).fill('A quiet river')
    const checkbox = page.getByRole('checkbox',{name:'使用工作台密钥'})
    await expect(checkbox).not.toBeChecked()
    await checkbox.check()
    await expect(page.getByText(/工作台账户 .*1111 扣费/)).toBeVisible()
    await connect('fixture-video-2222')
    const submit = page.getByTestId('video-submit')
    await submit.click()
    await expect(page.getByText(/工作台连接已变更/)).toBeVisible()
    expect(await calls()).toEqual(['GET /v1/models 1111','GET /v1/models 2222'])
    await page.getByRole('button',{name:'重新选择',exact:true}).click()
    await expect(page.getByText(/工作台账户 .*2222 扣费/)).toBeVisible()
    await expect(page.getByText(/工作台连接已变更/)).toHaveCount(0, {timeout:12000})
    await page.locator('[data-video-creation-panel] fieldset').filter({has:submit}).screenshot({path:info.outputPath('billing.png')})
    await submit.click()
    await expect.poll(calls).toContain('GET /v1/videos/new-job 2222')
    expect((await calls()).filter(call => call.startsWith('POST'))).toEqual(['POST /v1/videos 2222'])
    const rows = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>(resolve => {
        const req = indexedDB.open('gpt-image-playground')
        req.onsuccess = () => resolve(req.result)
      })
      try {
        return await new Promise<unknown[]>(resolve => {
          const req = db.transaction('videoTasks').objectStore('videoTasks').getAll()
          req.onsuccess = () => resolve(req.result)
        })
      } finally { db.close() }
    })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({remoteTaskId:'new-job',apiProfile:{
      profileId:'workbench',apiKey:'',sealedH3:expect.stringMatching(/^v1:/),
    }})
    expect(JSON.stringify(rows)).not.toMatch(/fixture-video|accountId/)
  } finally {
    await app.close()
  }
})
