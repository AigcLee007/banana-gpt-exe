import type { WorkbenchBridge } from './runtime/contracts'
import { scenarios, type Scenario } from './toolSimulation'
import { followExample, type ToolView } from './toolTimeline'

type Bridge = Pick<WorkbenchBridge, 'startExample' | 'resumeExample' | 'stop' | 'onEvent' | 'replay'>

export function desktopExamples(bridge: Bridge, profile?: string) {
  return (task: string, update: (scenario: Scenario, view: ToolView) => void) => {
    const key = `workbench:example:${JSON.stringify([profile, task])}`
    let id = ''
    let version = 0
    let scenario: Scenario = 'TOOL_USAGE_UNKNOWN'
    let status: ToolView['status'] | undefined
    let subscription: ReturnType<typeof followExample> | undefined
    let closed = false
    let controlling = false
    function error() {
      subscription?.close()
      status = 'failed'
      update(scenario, { status, calls: [], reason: 'unavailable' })
    }
    function follow() {
      subscription = followExample(bridge, id, (choice, view) => {
        if (!Object.hasOwn(scenarios, choice)) return error()
        scenario = choice as Scenario
        status = view.status
        update(scenario, view)
      }, error)
    }
    try {
      id = localStorage.getItem(key) ?? ''
      if (id) follow()
    } catch { error() }
    function reset() {
      version++
      controlling = false
      subscription?.close()
      if (id && (status === 'running' || status === 'paused')) void bridge.stop(id).catch(() => {})
      id = ''
      status = undefined
      try { localStorage.removeItem(key) } catch { /* storage unavailable */ }
    }
    async function control(resume: boolean) {
      if (closed || controlling || !id || (resume && status !== 'paused')) return
      controlling = true
      const token = version
      try {
        if (resume) await bridge.resumeExample(id)
        else await bridge.stop(id)
        if (token === version) await subscription?.recover()
      } catch { if (token === version) error() }
      finally { if (token === version) controlling = false }
    }
    return {
      close() {
        closed = true
        version++
        subscription?.close()
        if (status === 'running') void bridge.stop(id).catch(() => {})
      },
      reset() { if (!closed) reset() },
      async start(choice: Scenario) {
        if (closed) return
        reset()
        scenario = choice
        const token = version
        const next = crypto.randomUUID()
        try {
          localStorage.setItem(key, next)
          id = next
          await bridge.startExample(next, choice)
          if (token !== version) {
            await bridge.stop(next)
            return
          }
          follow()
        } catch {
          if (token === version) error()
        }
      },
      resume: () => control(true),
      stop: () => control(false),
    }
  }
}
