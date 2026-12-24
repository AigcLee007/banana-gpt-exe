// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { useReplay } from './ToolReplay'
import type { toolSessions } from './toolSessions'

it('shares one task subscription and ignores stale callbacks after leaving and returning', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const updates: Parameters<ReturnType<typeof toolSessions>>[1][] = []
  const close = vi.fn()
  const open: ReturnType<typeof toolSessions> = (_, update) => {
    updates.push(update)
    return { close, reset: vi.fn(), start: vi.fn(), resume: vi.fn(), stop: vi.fn() }
  }
  let state!: ReturnType<typeof useReplay>
  function Probe({ task }: { task: string }) { state = useReplay(open, task); return null }
  const root = createRoot(document.createElement('div'))
  const show = (task: string) => act(() => root.render(createElement(Probe, { task })))
  const done = { status: 'completed' as const, calls: [] }
  await show('a')
  act(() => updates[0]('completed', done))
  await show('a')
  expect(state.view).toBe(done)
  expect(updates).toHaveLength(1)
  await show('b')
  expect(state.view).toBeUndefined()
  await show('a')
  act(() => updates[0]('completed', done))
  expect(state.view).toBeUndefined()
  act(() => updates[2]('completed', done))
  act(() => state.start())
  expect(state.view).toBeUndefined()
  act(() => root.unmount())
  expect(close).toHaveBeenCalledTimes(3)
})
