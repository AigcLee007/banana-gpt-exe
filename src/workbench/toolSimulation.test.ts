import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { simulateTools } from './toolSimulation'
import { toolTimeline, type ToolView } from './toolTimeline'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

it.each(['completed', 'failed'] as const)('replays the %s preview from recorded events', scenario => {
  const views: ToolView[] = []
  const run = simulateTools('a', scenario, toolTimeline('a', view => views.push(view)))
  vi.runAllTimers()
  expect(views.at(-1)?.status).toBe(scenario)
  expect(views.at(-1)?.calls[1].status).toBe(scenario)
  expect(views[2].calls[0].progress).toBe(50)
  const replay: ToolView[] = []
  run.replay().reverse().forEach(toolTimeline('a', view => replay.push(view)))
  expect(replay).toEqual(views)
})

it.each(['TOOL_USAGE_UNKNOWN', 'TOOL_BUDGET'] as const)('resumes %s only once', scenario => {
  const run = simulateTools('a', scenario, vi.fn())
  vi.runAllTimers()
  expect(run.replay().at(-1)).toMatchObject({ kind: 'run.paused', payload: { code: scenario } })
  run.resume()
  run.resume()
  vi.runAllTimers()
  expect(run.replay(5).map(e => e.kind)).toEqual([
    'run.resumed', 'tool.started', 'tool.progress', 'tool.completed', 'run.completed',
  ])
})

it.each([0, 600, 1200])('stops at %i ms and cannot resume', ms => {
  const run = simulateTools('a', 'TOOL_BUDGET', vi.fn())
  vi.advanceTimersByTime(ms)
  run.stop()
  run.stop()
  run.resume()
  vi.runAllTimers()
  expect(run.replay().at(-1)?.kind).toBe('run.cancelled')
  expect(run.replay().filter(e => e.kind === 'run.cancelled')).toHaveLength(1)
})
