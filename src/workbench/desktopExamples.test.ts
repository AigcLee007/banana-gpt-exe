import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { desktopExamples } from './desktopExamples'
import type { WorkbenchEvent } from './runtime/contracts'

beforeEach(() => {
  const data = new Map()
  vi.stubGlobal('localStorage', { getItem: data.get.bind(data), setItem: data.set.bind(data), removeItem: data.delete.bind(data) })
})
afterEach(() => { vi.unstubAllGlobals() })

function fixture() {
  const events: WorkbenchEvent[] = []
  const bridge = {
    startExample: vi.fn(async (runId: string) => {
      events.push({ runId, seq: 1, kind: 'run.started', payload: { scenario: 'TOOL_BUDGET' } },
        { runId, seq: 2, kind: 'run.paused', payload: { code: 'TOOL_BUDGET' } })
      return { runId }
    }),
    replay: vi.fn(async (id: string, cursor: number) => events.filter(e => e.runId === id && e.seq > cursor)),
    resumeExample: vi.fn(async () => {}), stop: vi.fn(async () => {}), onEvent: () => vi.fn(),
  }
  return { bridge, events }
}

it('restores by profile and task without automatically restarting or resuming', async () => {
  const { bridge, events } = fixture()
  const first = desktopExamples(bridge, 'one')('task', vi.fn())
  await first.start('TOOL_BUDGET')
  first.close()
  const update = vi.fn()
  desktopExamples(bridge, 'two')('task', update)
  desktopExamples(bridge, 'one')('other', update)
  expect(bridge.replay).toHaveBeenCalledOnce()
  const restored = desktopExamples(bridge, 'one')('task', update)
  await vi.waitFor(() => expect(update.mock.lastCall?.[1].status).toBe('paused'))
  expect(bridge.startExample).toHaveBeenCalledOnce()
  expect(bridge.resumeExample).not.toHaveBeenCalled()
  events.push({ runId: events[0].runId, seq: 3, kind: 'run.failed', payload: { code: 'interrupted' } })
  restored.close()
  desktopExamples(bridge, 'one')('task', update)
  await vi.waitFor(() => expect(update.mock.lastCall?.[1].reason).toBe('interrupted'))
  expect(bridge.stop).not.toHaveBeenCalled()
})

it('stops a late start after switching away and ignores stale controls', async () => {
  const { bridge } = fixture()
  const update = vi.fn()
  const session = desktopExamples(bridge)('task', update)
  const starting = session.start('TOOL_BUDGET')
  session.close()
  await starting
  await session.resume()
  expect(bridge.stop).toHaveBeenCalledOnce()
  expect(bridge.resumeExample).not.toHaveBeenCalled()
  expect(update).not.toHaveBeenCalled()
})
