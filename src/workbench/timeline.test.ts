import { expect, it, vi } from 'vitest'
import { acceptEvent, followRun } from './timeline'
import type { WorkbenchEvent } from './runtime/contracts'

it('迟到、重复和错任务的事件不改变当前对话', () => {
  expect(acceptEvent('r', 4, { runId: 'r', seq: 4 })).toBe('ignore')
  expect(acceptEvent('r', 4, { runId: 'other', seq: 5 })).toBe('ignore')
  expect(acceptEvent('r', 4, { runId: 'r', seq: 7 })).toBe('replay')
  expect(acceptEvent('r', 4, { runId: 'r', seq: 5 })).toBe('append')
})

const event = (seq: number, kind = 'text.delta') => ({ runId: 'r', seq, kind, payload: { text: String(seq) } })

it('先订阅，再从零回放，按游标补齐缺口并忽略终态后的事件', async () => {
  let emit!: (event: WorkbenchEvent) => void
  const unsubscribe = vi.fn()
  const replay = vi.fn(async (_id: string, after: number) => {
    if (!after) emit(event(3))
    return after ? [event(2), event(3)] : [event(1), event(1)]
  })
  const update = vi.fn()
  const dispose = followRun({ onEvent(fn) { emit = fn; return unsubscribe }, replay }, 'r', update, vi.fn())
  await vi.waitFor(() => expect(update).toHaveBeenLastCalledWith({ text: '123', status: 'running' }))
  expect(replay.mock.calls).toEqual([['r', 0], ['r', 1]])
  emit(event(4, 'run.cancelled'))
  emit(event(5, 'run.completed'))
  expect(update).toHaveBeenLastCalledWith({ text: '123', status: 'cancelled' })
  dispose()
  expect(unsubscribe).toHaveBeenCalledOnce()
})

it('卸载后忽略在途回放', async () => {
  const update = vi.fn()
  const dispose = followRun({ onEvent: () => () => {}, replay: async () => [event(1)] }, 'r', update, vi.fn())
  dispose()
  await Promise.resolve()
  expect(update).not.toHaveBeenCalled()
})

it('无法补齐缺口时中止回放，不展示缺号后的完成状态', async () => {
  const unavailable = vi.fn()
  const update = vi.fn()
  const replay = vi.fn(async () => [event(2, 'run.completed')])
  const dispose = followRun({ onEvent: () => () => {}, replay }, 'r', update, unavailable)
  await vi.waitFor(() => expect(unavailable).toHaveBeenCalledOnce())
  expect(update).not.toHaveBeenCalled()
  expect(replay).toHaveBeenCalledOnce()
  dispose()
})
