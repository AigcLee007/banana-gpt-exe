import { simulateTools, type Scenario } from './toolSimulation'
import { toolTimeline, type ToolView } from './toolTimeline'

type Entry = {
  scenario: Scenario
  view: ToolView
  run: ReturnType<typeof simulateTools>
  notify?: (scenario: Scenario, view: ToolView) => void
}

// One instance per workspace login. Keep only paused examples across task changes.
export function toolSessions() {
  const paused = new Map<string, Entry>()
  let detach: (() => void) | undefined
  return (key: string, update: (scenario: Scenario, view: ToolView) => void) => {
    detach?.()
    let current = paused.get(key)
    paused.delete(key)
    let active = true
    if (current) {
      current.notify = update
      update(current.scenario, current.view)
    }
    function close() {
      if (!active) return
      active = false
      if (current) current.notify = undefined
      if (current?.view.status === 'paused') {
        if (paused.size >= 16) paused.delete(paused.keys().next().value!)
        paused.set(key, current)
      } else current?.run.stop()
    }
    detach = close
    return {
      close,
      reset() {
        if (!active) return
        current?.run.stop()
        current = undefined
      },
      start(scenario: Scenario) {
        if (!active) return
        current?.run.stop()
        const id = crypto.randomUUID()
        const entry = { scenario } as Entry
        current = entry
        entry.notify = update
        entry.run = simulateTools(id, scenario, toolTimeline(id, view => {
          entry.view = view
          entry.notify?.(scenario, view)
        }))
      },
      stop() {
        if (active) current?.run.stop()
      },
      resume() {
        if (!active || current?.view.status !== 'paused') return
        current.run.resume()
      },
    }
  }
}
