import { expect, test, type TestInfo } from '@playwright/test'
import { launchOffline } from './offline'
import type {} from '../../src/workbench/runtime/contracts'

async function open(info: TestInfo) {
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const app = await launchOffline({
    executablePath,
    args: ['--user-data-dir=' + info.outputPath('profile'), ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' },
  })
  try {
    await app.evaluate(() => {
      Reflect.set(globalThis, 'posts', 0)
      globalThis.fetch = async (url, init) => {
        if (init?.method === 'POST') Reflect.set(globalThis, 'posts', Reflect.get(globalThis, 'posts') + 1)
        if (url !== 'https://vip.aittco.com/v1/models') throw Error('Unexpected request')
        return Response.json({ data: [{ id: 'gpt-6-astra' }] })
      }
    })
    const page = await app.firstWindow()
    await expect(page.getByRole('textbox', { name: '任务输入' })).toBeVisible()
    return { app, page }
  } catch (error) {
    await app.close()
    throw error
  }
}

test('long reply checkpoints preserve every delta and draft', async ({}, info) => {
  test.setTimeout(90000)
  const { app, page } = await open(info)
  try {
    const result = await page.evaluate(async () => {
      const api = window.workbench!
      await api.connect('offline-storage-1234')
      const { session } = await api.openWorkspace()
      const turn = { prompt: '长回复', answer: 'x'.repeat(1024 * 1024), status: 'running' as const, error: '' }
      await api.saveWorkspace(session, { active: 't', projects: [{ id: 'p', name: '测试' }],
        tasks: [{ id: 't', project: 'p', draft: '', turns: [turn] }] })
      const times: number[] = [], checkpoints: number[] = []
      let answer = turn.answer
      for (let i = 1; i <= 67; i++) {
        const delta = `${i}🌱\n` + '茶'.repeat(1024)
        const start = performance.now()
        await api.saveReply(session, 't', { count: 1, delta, offset: answer.length, status: 'running', error: '' })
        const ms = performance.now() - start
        if (i % 33) times.push(ms)
        else checkpoints.push(ms)
        answer += delta
        if (i === 32) await api.saveDraft(session, 't', '草稿')
      }
      const restored = await api.openWorkspace()
      const task = restored.data!.tasks[0]
      await api.saveReply(restored.session, 't', { count: 1, delta: '尾', offset: answer.length, status: 'done', error: '' })
      const last = (await api.openWorkspace()).data!.tasks[0].turns[0]
      times.sort((a, b) => a - b)
      return { draft: task.draft, checkpoint: task.turns[0].answer === answer,
        finished: last.status === 'done' && last.answer === answer + '尾',
        median: times[32], p95: times[61], checkpoints }
    })
    expect(result).toMatchObject({ draft: '草稿', checkpoint: true, finished: true })
    console.log('1 MiB reply IPC round trips (ms)', result)
  } finally { await app.close() }
})
