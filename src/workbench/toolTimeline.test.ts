import { expect, it } from 'vitest'
import { hasExamplePreview, toolTimeline, type ToolView } from './toolTimeline'

function fixture() {
  const views: ToolView[] = []
  const append = toolTimeline('a', view => views.push(view))
  function send(seq: number, kind: string, id = 'x', runId = 'a', progress = 50) {
    append({ runId, seq, kind, payload: { toolCallId: id, name: id, progress, code: 'budget' } })
  }
  return { send, views }
}

it('orders interleaved calls, ignores stale runs, duplicate replay and regressing progress', () => {
  const { send, views } = fixture()
  send(1, 'run.cancelled', 'x', 'other')
  send(2, 'tool.started', 'y')
  send(2, 'run.failed')
  expect(views).toHaveLength(0)
  send(1, 'tool.started')
  send(3, 'tool.progress')
  send(4, 'tool.progress', 'x', 'a', 10)
  send(5, 'tool.completed', 'y')
  send(5, 'run.failed')
  expect(views[3].calls[0].progress).toBe(50)
  expect(views[4].calls.map(c => c.status)).toEqual(['running', 'completed'])
  send(6, 'run.cancelled')
  send(7, 'tool.completed')
  expect(views).toHaveLength(6)
  expect(views[5].calls.map(c => c.status)).toEqual(['cancelled', 'completed'])
})

it('pauses until explicit resume and retains failures', () => {
  const { send, views } = fixture()
  send(1, 'tool.started')
  send(2, 'run.paused')
  send(3, 'tool.completed')
  expect(views[2]).toMatchObject({ status: 'paused', reason: 'budget', calls: [{ status: 'running' }] })
  send(4, 'run.resumed')
  send(5, 'tool.failed')
  send(6, 'tool.completed')
  send(7, 'run.failed')
  expect(views[6]).toMatchObject({ status: 'failed', calls: [{ status: 'failed' }] })
})

it('shows the example composition only after both the preview and the replay complete', () => {
  const preview = { id: 'preview', name: '生成构图预览', status: 'completed' as const, progress: 100 }
  expect(hasExamplePreview()).toBe(false)
  for (const status of ['running', 'paused', 'failed', 'cancelled'] as const)
    expect(hasExamplePreview({ status, calls: [preview] })).toBe(false)
  expect(hasExamplePreview({ status: 'completed', calls: [{ ...preview, id: 'size' }] })).toBe(false)
  expect(hasExamplePreview({ status: 'completed', calls: [{ ...preview, status: 'failed' }] })).toBe(false)
  expect(hasExamplePreview({ status: 'completed', calls: [preview] })).toBe(true)
})
