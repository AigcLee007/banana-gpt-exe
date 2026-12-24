import type { WorkbenchBridge, WorkbenchEvent } from './runtime/contracts'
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

export function hasExamplePreview(view?: ToolView) {
  return view?.status === 'completed' && view.calls.some(call => call.id === 'preview' && call.status === 'completed')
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
      reason = typeof payload.code === 'string' ? payload.code : undefined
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

// A fixed example emits at most ten events. Reads never initiate or resume work.
export function followExample(bridge: Pick<WorkbenchBridge, 'onEvent' | 'replay'>, id: string,
  update: (scenario: string, view: ToolView) => void, unavailable: () => void) {
  let cursor = 0
  let scenario = ''
  let closed = false
  let reading = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const pending = new Map<number, WorkbenchEvent>()
  const append = toolTimeline(id, view => {
    update(scenario, view)
    clearTimeout(timer)
    if (view.status === 'running') timer = setTimeout(recover, 3000)
    else if (view.status !== 'paused') close()
  })
  function close() {
    if (closed) return
    closed = true
    clearTimeout(timer)
    unsubscribe()
  }
  function drain() {
    while (!closed && pending.has(cursor + 1)) {
      const event = pending.get(++cursor)!
      pending.delete(cursor)
      if (cursor === 1) {
        if (event.kind !== 'run.started' || typeof event.payload.scenario !== 'string') {
          close()
          unavailable()
          return
        }
        scenario = event.payload.scenario
      }
      append(event)
    }
  }
  function buffer(event: WorkbenchEvent) {
    if (event.runId === id && Number.isSafeInteger(event.seq) && event.seq > cursor && event.seq <= 10)
      pending.set(event.seq, event)
  }
  async function recover() {
    if (closed || reading) return
    reading = true
    try {
      do {
        const before = cursor
        const events = await bridge.replay(id, cursor)
        if (closed) return
        events.forEach(buffer)
        drain()
        if (cursor === before && (!cursor || pending.size)) throw Error('missing events')
      } while (!closed && pending.size)
    } catch {
      if (!closed) {
        close()
        unavailable()
      }
    } finally { reading = false }
  }
  const unsubscribe = bridge.onEvent(event => {
    if (closed || event.runId !== id) return
    buffer(event)
    if (!reading) {
      drain()
      if (pending.size) void recover()
    }
  })
  void recover()
  return { close, recover }
}
