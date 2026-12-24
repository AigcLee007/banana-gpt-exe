import type { WorkbenchBridge } from './runtime/contracts'

type Preview = Awaited<ReturnType<WorkbenchBridge['previewProject']>>
type Entry = Preview['entries'][number] & { change?: 'added' | 'removed' | 'type' }

export function directoryChanges(current: Preview, previous?: Preview): Entry[] {
  if (!previous || previous.truncated || current.truncated) return current.entries
  const before = new Map(previous.entries.map(entry => [entry.name, entry.kind]))
  const changed: Entry[] = [], unchanged: Entry[] = []
  for (const entry of current.entries) {
    const kind = before.get(entry.name)
    if (kind === entry.kind) unchanged.push(entry)
    else changed.push({ ...entry, change: kind ? 'type' : 'added' })
    before.delete(entry.name)
  }
  for (const [name, kind] of before) changed.push({ name, kind, change: 'removed' })
  return changed.concat(unchanged)
}
