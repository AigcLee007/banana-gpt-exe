import type { WorkbenchEvent } from './runtime/contracts'
import { acceptEvent } from './timeline'

export type ToolCall = {
  id: string
  name: string
  status: 'running' | 'completed' | 'failed' | 'cancelled'
  progress: number
  result?: string
}
export type ToolView = {
  calls: ToolCall[]
  status: 'running' | 'paused' | 'completed' | 'failed' | 'cancelled'
  reason?: string
}

export function toolTimeline(runId: string, update: (view: ToolView) => void) {
  const pending = new Map<number, WorkbenchEvent>()
  const calls = new Map<string, ToolCall>()
  let last = 0
  let status: ToolView['status'] = 'running'
  let reason: string | undefined
  function apply({ kind, payload }: WorkbenchEvent) {
    if (status === 'paused' && kind !== 'run.resumed' && kind !== 'run.cancelled' && kind !== 'run.failed') return
    if (kind === 'run.paused') {
      status = 'paused'
      reason = String(payload.code)
    } else if (kind === 'run.resumed') {
      status = 'running'
      reason = undefined
    } else if (kind === 'run.cancelled' || kind === 'run.failed' || kind === 'run.completed') {
      status = kind === 'run.cancelled' ? 'cancelled' : kind === 'run.failed' ? 'failed' : 'completed'
      for (const call of calls.values()) {
        if (call.status === 'running') calls.set(call.id, { ...call, status: 'cancelled' })
      }
    } else {
      const { toolCallId: id, name, progress, result } = payload
      if (typeof id !== 'string' || !id) return
      const call = calls.get(id)
      if (!call && kind === 'tool.started' && typeof name === 'string') {
        calls.set(id, { id, name, progress: 0, status: 'running' })
      } else if (call?.status === 'running') {
        if (kind === 'tool.progress' && typeof progress === 'number' && progress > call.progress && progress < 100)
          calls.set(id, { ...call, progress })
        if (kind === 'tool.completed' || kind === 'tool.failed') {
          const done = kind === 'tool.completed'
          calls.set(id, { ...call, status: done ? 'completed' : 'failed',
            progress: done ? 100 : call.progress, result: typeof result === 'string' ? result : undefined })
        }
      }
    }
  }
  return (event: WorkbenchEvent) => {
    if (!Number.isSafeInteger(event.seq) || acceptEvent(runId, last, event) === 'ignore' ||
        pending.has(event.seq) || event.seq > last + 256) return
    pending.set(event.seq, event)
    while (pending.has(last + 1) && (status === 'running' || status === 'paused')) {
      const next = pending.get(++last)!
      pending.delete(last)
      apply(next)
      update({ calls: [...calls.values()], status, reason })
    }
  }
}
