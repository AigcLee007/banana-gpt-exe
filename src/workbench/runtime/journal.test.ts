import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const load = createRequire(import.meta.url)
const { DatabaseSync } = load('node:sqlite')
const { openJournal } = load('../../../electron/workbench/journal.cjs')
const request = {
  runId: 'a',
  projectId: 'p',
  threadId: 't',
  profileId: 'u',
  modelId: 'm',
  input: 'private-input-marker',
  permission: 'default',
  mode: 'chat',
}
const payload = { threadId: 't', modelId: 'm', engine: 'local' }
let directory: string
let file: string
let journal: ReturnType<typeof openJournal>

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'wb-journal-'))
  file = join(directory, 'workbench', 'runtime.sqlite')
  journal = openJournal(file)
})

afterEach(() => {
  vi.useRealTimers()
  journal.close()
  rmSync(directory, { recursive: true, force: true })
})

it.each(['completed', 'failed', 'TOOL_BUDGET', 'TOOL_USAGE_UNKNOWN'])('journals the fixed example %s before notifying', scenario => {
  vi.useFakeTimers()
  const { createSimulations } = load('../../../electron/workbench/simulations.cjs')
  let owner = 'a'
  const snapshots: unknown[] = []
  const sim = createSimulations(journal, () => snapshots.push(journal.replay('demo').at(-1)), () => owner)
  sim.start('demo', scenario)
  vi.runAllTimers()
  if (scenario.startsWith('TOOL_')) {
    expect(snapshots.at(-1)).toMatchObject({ kind: 'run.paused' })
    owner = 'b'
    expect(() => sim.resume('demo')).toThrow()
    sim.stop('demo')
    expect(journal.replay('demo', 0, owner)).toEqual([])
    owner = 'a'
    sim.resume('demo')
    expect(() => sim.resume('demo')).toThrow()
    vi.runAllTimers()
  }
  expect(snapshots.at(-1)).toMatchObject({ kind: scenario === 'failed' ? 'run.failed' : 'run.completed' })
  expect(journal.replay('demo')).toEqual(snapshots)
  expect(journal.interrupt()).toEqual([])
})

it('interrupts a paused example once on database reopen without executing the preview', () => {
  vi.useFakeTimers()
  const { createSimulations } = load('../../../electron/workbench/simulations.cjs')
  const sim = createSimulations(journal, vi.fn(), () => 'a')
  sim.start('demo', 'TOOL_BUDGET')
  vi.runAllTimers()
  journal.close()
  journal = openJournal(file)
  expect(journal.interrupt()).toMatchObject([{ kind: 'run.failed', payload: { code: 'interrupted' } }])
  expect(journal.interrupt()).toEqual([])
  expect(journal.replay('demo')).toHaveLength(6)
})

it('persists committed events before delivery and replays only the requested suffix', () => {
  const first = journal.start(request, payload)
  expect(first).toEqual({ runId: 'a', seq: 1, kind: 'run.started', payload })
  expect(() => journal.start(request, payload)).toThrow()
  const second = journal.append('a', 'text.delta', { text: '你好' })
  expect(second).toEqual({ runId: 'a', seq: 2, kind: 'text.delta', payload: { text: '你好' } })
  journal.close()
  expect(readFileSync(file).includes(request.input)).toBe(false)
  journal = openJournal(file)
  expect(journal.replay('a', 0)).toEqual([first, second])
  expect(journal.replay('a', 1)).toEqual([second])
  expect(journal.replay('a', 2)).toEqual([])
})

it('rolls back run creation, sequence and terminal state if an event insert fails', () => {
  const db = new DatabaseSync(file)
  try {
    db.exec(`CREATE TRIGGER fail BEFORE INSERT ON events WHEN NEW.payload_json = '{}'
      BEGIN SELECT RAISE(ABORT, 'insert failed'); END`)
    expect(() => journal.start(request, {})).toThrow('insert failed')
    journal.start(request, payload)
    expect(() => journal.append('a', 'run.completed', {})).toThrow('insert failed')
    expect(journal.append('a', 'run.cancelled', { code: 'cancelled' })).toMatchObject({ seq: 2 })
  } finally {
    db.close()
  }
})

it.each(['run.completed', 'run.cancelled', 'run.failed'])(
  'seals %s across restart and interrupts only unfinished runs once',
  (kind) => {
    for (const runId of ['a', 'b', 'c']) journal.start({ ...request, runId }, payload)
    const last = journal.append('a', kind, { summary: 'done' })
    journal.close()
    journal = openJournal(file)
    journal.interrupt()
    journal.interrupt()
    expect(journal.append('a', 'text.delta', { text: 'late' })).toBeNull()
    expect(journal.append('a', 'run.failed', {})).toBeNull()
    expect(journal.replay('a', 1)).toEqual([last])
    for (const runId of ['b', 'c']) {
      expect(journal.replay(runId, 1)).toEqual([
        { runId, seq: 2, kind: 'run.failed', payload: { code: 'interrupted' } },
      ])
    }
  },
)

it('refuses unknown database versions', () => {
  journal.close()
  const db = new DatabaseSync(file)
  db.exec('PRAGMA user_version = 999')
  db.close()
  expect(() => openJournal(file)).toThrow(/version/i)
})

it('does not replay another credential generation through a known run id', () => {
  journal.start(request, payload)
  expect(journal.replay('a', 0, request.profileId)).toHaveLength(1)
  expect(journal.replay('a', 0, 'other')).toEqual([])
})
