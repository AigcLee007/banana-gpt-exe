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

const { createRuntime } = load('../../../electron/workbench/runtime.cjs')

it('limits example control and durable replay to the original project and task', () => {
  vi.useFakeTimers()
  const original = { projectId: 'p', threadId: 'a' }
  let task = original
  const open = () => createRuntime(journal, vi.fn(), () => 'u', () => task)
  const runtime = open()
  runtime.startExample('demo', 'TOOL_BUDGET')
  vi.runAllTimers()
  journal.start(request, payload)
  for (task of [{ ...original, projectId: 'other' }, { ...original, threadId: 'b' }]) {
    expect(runtime.replay('demo', 0)).toEqual([])
    expect(runtime.replay('a', 0)).toHaveLength(1)
    expect(() => runtime.resumeExample('demo')).toThrow()
    runtime.stop('demo')
  }
  task = original
  runtime.resumeExample('demo')
  vi.runAllTimers()
  journal.close()
  journal = openJournal(file)
  const reopened = open()
  expect(reopened.replay('demo', 9)).toMatchObject([{ kind: 'run.completed' }])
  task = { ...original, threadId: 'b' }
  expect(reopened.replay('demo', 9)).toEqual([])
})

it('cancels running examples even when a task switch is reversed between ticks', () => {
  vi.useFakeTimers()
  const previous = new AbortController()
  let signal = previous.signal
  const runtime = createRuntime(journal, vi.fn(), () => 'u', () => ({ projectId: 'p', threadId: 'a', signal }))
  runtime.startExample('demo', 'completed')
  previous.abort()
  signal = new AbortController().signal
  vi.runAllTimers()
  expect(runtime.replay('demo', 2)).toMatchObject([{ kind: 'run.cancelled' }])
})

it('reclaims only the oldest same-account pause and rolls back a failed replacement', () => {
  vi.useFakeTimers()
  let owner = 'a'
  const runtime = createRuntime(journal, vi.fn(), () => owner)
  runtime.startExample('foreign', 'TOOL_BUDGET')
  owner = 'b'
  vi.runAllTimers()
  // Start a pause with its own account active throughout both timer ticks.
  owner = 'a'
  runtime.startExample('other', 'TOOL_BUDGET')
  vi.runAllTimers()
  owner = 'b'
  for (let i = 0; i < 15; i++) runtime.startExample(String(i), 'TOOL_BUDGET')
  vi.runAllTimers()
  runtime.startExample('running', 'completed')
  owner = 'c'
  expect(() => runtime.startExample('full', 'completed')).toThrow()
  owner = 'b'
  expect(() => runtime.startExample('foreign', 'completed')).toThrow()
  expect(runtime.replay('0', 4)).toMatchObject([{ kind: 'run.paused' }])
  runtime.startExample('new', 'completed')
  expect(runtime.replay('0', 5)).toMatchObject([{ kind: 'run.cancelled' }])
  expect(() => runtime.resumeExample('0')).toThrow()
  expect(journal.replay('other').at(-1).kind).toBe('run.paused')
  vi.runAllTimers()
  expect(runtime.replay('running', 0).at(-1).kind).toBe('run.completed')
  runtime.closeExamples()
  expect(journal.interrupt()).toEqual([])
})

it.each(['run.paused', 'run.completed', 'run.resumed', 'run.cancelled'])('never publishes uncommitted %s', kind => {
  vi.useFakeTimers()
  const notify = vi.fn()
  const runtime = createRuntime(journal, notify)
  const append = journal.append
  journal.append = (id: string, event: string, data: unknown) => {
    if (event === kind || event === 'run.failed') throw Error('disk full')
    return append(id, event, data)
  }
  runtime.startExample('demo', kind === 'run.completed' ? 'completed' : 'TOOL_BUDGET')
  vi.runAllTimers()
  if (kind === 'run.resumed') expect(() => runtime.resumeExample('demo')).toThrow()
  if (kind === 'run.cancelled') expect(() => runtime.stop('demo')).toThrow()
  expect(notify.mock.calls.map(([event]) => event)).toEqual(journal.replay('demo'))
  expect(notify.mock.calls.map(([event]) => event.kind)).not.toContain(kind)
  if (kind !== 'run.resumed') expect(() => runtime.replay('demo', 0)).toThrow()
  journal.append = append
  runtime.closeExamples()
  expect(journal.replay('demo').at(-1)).toMatchObject({ kind: 'run.failed', payload: { code: 'interrupted' } })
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
