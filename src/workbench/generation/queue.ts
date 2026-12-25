import { useSyncExternalStore } from 'react'
import { withDesktopWork } from '../../lib/desktopWorkActivity'

export type Job = {
  prompt: string
  model: string
  count: number
  bytes: number
  execute: (signal: AbortSignal, progress: (run: string, completed: number) => void) => Promise<void>
  error: (error: unknown, cancelled: boolean) => void
}
type Entry = Job & { id: string; controller: AbortController; started: number; run?: string; completed?: number }

// Authorization is deliberately in memory. Neither navigation to another task nor
// recovery after a restart can spend an old approval.
export class ImageQueue {
  private rows: Entry[] = []
  private listeners = new Set<() => void>()
  private paused = false
  private snapshot = { rows: this.rows, paused: false }
  read = () => this.snapshot
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  private emit() {
    this.snapshot = { rows: this.rows, paused: this.paused }
    for (const listener of this.listeners) listener()
  }
  add(job: Job) {
    if (this.rows.length >= 8 || this.rows.reduce((n, row) => n + row.bytes, job.bytes) > 192 * 1024 * 1024)
      return false
    this.rows = [...this.rows, { ...job, id: crypto.randomUUID(), controller: new AbortController(), started: 0 }]
    this.emit()
    void this.run()
    return true
  }
  pause(value: boolean) {
    this.paused = value
    this.emit()
    void this.run()
  }
  advance(id: string) {
    const index = this.rows.findIndex((item) => item.id === id)
    if (index <= 0 || this.rows[index - 1].started) return
    const next = this.rows.slice()
    next.splice(index - 1, 0, ...next.splice(index, 1))
    this.rows = next
    this.emit()
  }
  cancel(id: string) {
    const row = this.rows.find((item) => item.id === id)
    if (!row) return
    row.controller.abort()
    if (!row.started) this.rows = this.rows.filter((item) => item !== row)
    if (!this.rows.length) this.paused = false
    this.emit()
  }
  clear() {
    const rows = this.rows
    this.rows = []
    for (const row of rows) row.controller.abort()
    this.paused = false
    this.emit()
  }
  private async run() {
    const row = this.rows[0]
    if (!row || row.started || this.paused) return
    row.started = Date.now()
    this.emit()
    try {
      await withDesktopWork(() =>
        row.execute(row.controller.signal, (run, completed) => {
          if (this.rows[0] !== row) return
          row.run = run
          row.completed = completed
          this.emit()
        }),
      )
    } catch (error) {
      if (!this.rows.includes(row)) return
      if (!row.controller.signal.aborted && this.rows.length > 1) this.paused = true
      row.error(error, row.controller.signal.aborted)
    } finally {
      this.rows = this.rows.filter((item) => item !== row)
      if (!this.rows.length) this.paused = false
      this.emit()
      void this.run()
    }
  }
}
export function useJobs(queue: ImageQueue) {
  return useSyncExternalStore(queue.subscribe, queue.read)
}
