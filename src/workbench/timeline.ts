import type { WorkbenchBridge, WorkbenchEvent } from './runtime/contracts'

export function acceptEvent(runId: string, last: number, event: Pick<WorkbenchEvent, 'runId' | 'seq'>) {
  if (event.runId !== runId || event.seq <= last) return 'ignore'
  return event.seq === last + 1 ? 'append' : 'replay'
}

export interface RunView {
  text: string
  status: 'running' | 'completed' | 'cancelled' | 'failed'
}

export function followRun(
  bridge: Pick<WorkbenchBridge, 'onEvent' | 'replay'>,
  runId: string,
  update: (view: RunView) => void,
  unavailable: () => void,
) {
  const pending = new Map<number, WorkbenchEvent>()
  let last = 0
  let disposed = false
  let replaying = false
  let status: RunView['status'] = 'running'
  let text = ''

  function append(event: WorkbenchEvent) {
    if (disposed || status !== 'running' || acceptEvent(runId, last, event) === 'ignore') return
    pending.set(event.seq, event)
    if (!pending.has(last + 1)) return

    while (status === 'running') {
      const next = pending.get(last + 1)
      if (!next) break
      pending.delete(++last)
      if (next.kind === 'text.delta' && typeof next.payload.text === 'string') text += next.payload.text
      if (next.kind === 'run.completed') status = 'completed'
      if (next.kind === 'run.cancelled') status = 'cancelled'
      if (next.kind === 'run.failed') status = 'failed'
    }
    update({ text, status })
  }

  async function recover() {
    if (replaying || disposed || status !== 'running') return
    replaying = true
    try {
      do {
        const cursor = last
        const events = await bridge.replay(runId, cursor)
        if (disposed || status !== 'running') return
        events.forEach(append)
        if (cursor === last) {
          unavailable()
          return
        }
      } while (pending.size && status === 'running')
    } catch {
      if (!disposed && status === 'running') unavailable()
    } finally {
      replaying = false
    }
  }

  const unsubscribe = bridge.onEvent((event) => {
    append(event)
    if (pending.size) void recover()
  })
  void recover()
  return () => {
    disposed = true
    unsubscribe()
  }
}
