import { expect, it } from 'vitest'
import { directoryChanges } from './directoryChanges'

const file = { name: '茶社', kind: 'file' as const }
const folder = { ...file, kind: 'folder' as const }
const before = { entries: [file, { ...file, name: 'old' }], truncated: false }
const after = { entries: [folder, { ...file, name: 'new' }], truncated: false }

it('reports type changes once, keeping distinct additions and removals', () => {
  expect(directoryChanges(after, before)).toEqual([
    { ...folder, change: 'type' }, { ...after.entries[1], change: 'added' }, { ...before.entries[1], change: 'removed' },
  ])
  expect(directoryChanges(before, after)[0]).toMatchObject({ ...file, change: 'type' })
  expect(directoryChanges(before, before).every(row => !row.change)).toBe(true)
})

it('never infers changes from an incomplete or missing baseline', () => {
  for (const rows of [directoryChanges(after), directoryChanges(after, { ...before, truncated: true }),
    directoryChanges({ ...after, truncated: true }, before)]) expect(rows).toEqual(after.entries)
})
