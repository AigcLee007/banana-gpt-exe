import { expect, it, vi } from 'vitest'
import { followExample } from './toolTimeline'
import type { WorkbenchEvent } from './runtime/contracts'

function event(seq: number, kind: string) {
  return { runId: 'r', seq, kind, payload: { scenario: 'completed', code: 'interrupted' } }
}
function setup() {
  const history = [event(1, 'run.started')]
  const off = vi.fn(), update = vi.fn(), error = vi.fn()
  let send!: (e: WorkbenchEvent) => void
  const replay = vi.fn(async (_id: string, cursor: number) => history.slice(cursor))
  const sub = followExample({ replay, onEvent(fn) { send = fn; return off } }, 'r', update, error)
  return { history, off, update, error, replay, send, sub }
}

it('buffers broadcasts during initial read and fills gaps without duplicating events', async () => {
  const f = setup()
  f.history.push(event(2, 'tool.started'), event(3, 'run.failed'))
  f.send(f.history[2])
  await vi.waitFor(() => expect(f.off).toHaveBeenCalledOnce())
  expect(f.update).toHaveBeenCalledTimes(3)
  expect(f.update.mock.lastCall?.[1]).toMatchObject({ status: 'failed', reason: 'interrupted' })
  expect(f.replay).toHaveBeenLastCalledWith('r', 1)
  expect(f.error).not.toHaveBeenCalled()
})
it('rejects an unfillable gap and detaches', async () => {
  const f = setup()
  f.send(event(3, 'run.completed'))
  await vi.waitFor(() => expect(f.error).toHaveBeenCalledOnce())
  expect(f.off).toHaveBeenCalledOnce()
})
it('ignores pending reads after unmount', async () => {
  const f = setup()
  f.sub.close()
  await Promise.resolve()
  expect(f.update).not.toHaveBeenCalled()
})
it('recovers a lost terminal notification from the journal', async () => {
  vi.useFakeTimers()
  try {
    const f = setup()
    await Promise.resolve()
    f.history.push(event(2, 'run.completed'))
    await vi.advanceTimersByTimeAsync(3100)
    expect(f.update.mock.lastCall?.[1].status).toBe('completed')
    expect(f.off).toHaveBeenCalledOnce()
  } finally { vi.useRealTimers() }
})
