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

const image = { assetId: 'a', storage: 'images', storageId: 'h', outputIndex: 0, mime: 'image/png', width: 32, height: 24 }
const video = { ...image, assetId: 'v', storage: 'media', storageId: 'h', mime: 'video/mp4', durationMs: 1200, coverId: 'c' }

it('upgrades an existing v1 journal and restores only active project references after reopen', () => {
  journal.start(request, payload)
  journal.close()
  const old = new DatabaseSync(file)
  old.exec('DROP TABLE IF EXISTS project_assets')
  old.close()
  journal = openJournal(file)
  let projectId = 'p'
  let owner = 'u'
  const { signal } = new AbortController()
  const open = () => createRuntime(journal, vi.fn(), () => owner, () => ({ projectId, threadId: 'task:t', signal })).assets()
  const first = open()
  expect(first.bind(() => image)).toBe(true)
  expect(first.bind(() => image)).toBe(false)
  expect(() => first.bind(() => ({ ...image, storageId: 'different' }))).toThrow()
  expect(first.bind(() => video)).toBe(true)
  projectId = 'q'
  expect(() => first.list()).toThrow()
  expect(open().list()).toEqual([])
  open().bind(() => image)
  projectId = 'p'
  owner = 'other'
  expect(open().list()).toEqual([])
  expect(open().remove('a')).toBe(false)
  owner = 'u'
  expect(open().remove('a')).toBe(true)
  journal.close()
  journal = openJournal(file)
  expect(journal.replay('a')).toHaveLength(1)
  expect(open().bind(() => image)).toBe(false)
  expect(open().list()).toEqual([expect.objectContaining({ ...video, projectId, threadId: 'task:t' })])
  projectId = 'q'
  expect(open().list()).toEqual([expect.objectContaining({ ...image, projectId })])
})

it('rejects stale task scopes, offline diagnostics and invalid media metadata', () => {
  const controller = new AbortController()
  const task = () => ({ projectId: 'p', threadId: 'task:t', signal: controller.signal })
  expect(() => createRuntime(journal, vi.fn()).assets()).toThrow()
  const refs = createRuntime(journal, vi.fn(), () => 'u', task).assets()
  for (const patch of [{ storage: 'other' }, { mime: 'video/mp4' }, { width: -1 }, { assetId: '' }, { outputIndex: 0.5 }, { removedAt: 1 }]) {
    expect(() => refs.bind(() => ({ ...image, ...patch }))).toThrow()
  }
  expect(refs.list()).toEqual([])
  controller.abort()
  expect(() => refs.bind(() => image)).toThrow()
})

it('reads pending jobs for the original active task after restart without changing held budget', () => {
  journal.start(request, payload)
  journal.close()
  const db = new DatabaseSync(file)
  try {
    const seed = db.prepare(`INSERT INTO workbench_media
      (mediaTaskId, projectId, threadId, runId, toolCallId, ordinal, profileId, credentialRef,
      mediaModelId, adapter, requestRevision, approvedActionId, remoteTaskId, status, heldMilli, localTaskId)
      VALUES (?, 'p', 't', 'a', ?, ?, 'workbench', 'u', 'm', 'offline', 'v1', ?, ?, ?, ?, ?)`)
    seed.run('one', 'call', 0, 'action', null, 'submitting', 500, 'l1')
    expect(() => seed.run('dup', 'changed', 0, 'action', null, 'reserved', 500, 'l2')).toThrow(/UNIQUE/)
    expect(() => seed.run('dup', 'call', 0, 'changed', null, 'reserved', 500, 'l2')).toThrow(/UNIQUE/)
    expect(() => seed.run('bad', 'call', 1, 'action', null, 'reserved', -1, 'l2')).toThrow(/CHECK/)
    seed.run('two', 'call', 1, 'action', 'r2', 'polling', 700, 'l2')
    seed.run('three', 'call', 2, 'action', 'r3', 'done', 0, 'l3')
  } finally {
    db.close()
  }
  journal = openJournal(file)
  journal.interrupt()
  const { signal } = new AbortController()
  const pending = (owner = 'u', projectId = 'p', threadId = 't') => createRuntime(journal, vi.fn(),
    () => owner, () => ({ projectId, threadId, signal })).pendingMedia()
  const jobs = pending()
  expect(jobs).toEqual([
    { mediaTaskId: 'one', localTaskId: 'l1', remoteTaskId: null, heldMilli: 500, status: 'submitting', action: 'reconcile' },
    { mediaTaskId: 'two', localTaskId: 'l2', remoteTaskId: 'r2', heldMilli: 700, status: 'polling', action: 'poll' },
  ])
  expect(pending('other')).toEqual([])
  expect(pending('u', 'q')).toEqual([])
  expect(pending('u', 'p', 'other')).toEqual([])
  expect(pending()).toEqual(jobs)
})

it('migrates existing links and binds each saved task output once within its original scope', () => {
  const { signal } = new AbortController()
  const refs = (owner = 'u', projectId = 'p', threadId = 't') => createRuntime(journal, vi.fn(),
    () => owner, () => ({ projectId, threadId, signal })).assets()
  journal.start(request, payload)
  refs().bind(() => image)
  journal.close()
  const db = new DatabaseSync(file)
  try {
    db.exec(`DROP INDEX IF EXISTS project_asset_output`)
    if (db.prepare('PRAGMA table_info(project_assets)').all().some((row: { name: string }) => row.name === 'media_task_id')) {
      db.exec('ALTER TABLE project_assets DROP COLUMN media_task_id')
    }
    db.exec(`INSERT INTO workbench_media VALUES ('m1','p','t','a','call',0,'workbench','u','m','offline','v1','approved',NULL,'saving',500,NULL,'local1')`)
  } finally { db.close() }
  journal = openJournal(file)
  expect(load('../../../electron/workbench/media/retention.cjs').mayDelete(file, 'images', 'unregistered')).toBe(false)
  const output = { ...video, mediaTaskId: 'm1' }
  expect(refs().list()[0]).toMatchObject({ ...image, mediaTaskId: null })
  for (const scope of [refs('b'), refs('u', 'q'), refs('u', 'p', 'other')]) expect(() => scope.bind(() => output)).toThrow()
  expect(() => refs().bind(() => ({ ...output, mediaTaskId: 'missing' }))).toThrow()
  expect(refs().bind(() => output)).toBe(true)
  expect(refs().bind(() => output)).toBe(false)
  expect(() => refs().bind(() => video)).toThrow()
  expect(refs().remove('v')).toBe(true)
  expect(() => refs().bind(() => ({ ...output, assetId: 'duplicate' }))).toThrow()
  expect(refs().bind(() => ({ ...output, assetId: 'second', outputIndex: 1 }))).toBe(true)
})

it('protects shared sources and covers until the last removal, even with the workbench closed', () => {
  const { mayDelete } = load('../../../electron/workbench/media/retention.cjs')
  expect(mayDelete(join(directory, 'absent.sqlite'), 'images', 'h')).toBe(true)
  const { signal } = new AbortController()
  const refs = (projectId: string) => createRuntime(journal, vi.fn(), () => 'u', () => ({ projectId, threadId: 't', signal })).assets()
  refs('p').bind(() => image)
  refs('q').bind(() => image)
  refs('p').bind(() => video)
  refs('p').remove('a')
  journal.close()
  expect(mayDelete(file, 'images', 'h')).toBe(false)
  expect(mayDelete(file, 'media', 'h')).toBe(false)
  expect(mayDelete(file, 'media', 'c')).toBe(false)
  expect(mayDelete(file, 'images', 'other')).toBe(true)
  expect(mayDelete(file, 'images', null)).toBe(false)
  journal = openJournal(file)
  refs('q').remove('a')
  expect(mayDelete(file, 'images', 'h')).toBe(true)
  expect(mayDelete(file, 'media', null)).toBe(false)
  journal.close()
  const db = new DatabaseSync(file)
  db.exec('PRAGMA user_version = 999')
  db.close()
  expect(() => mayDelete(file, 'images', 'other')).toThrow()
})

it('paginates active links without returning private ledger or source task fields', () => {
  const { signal } = new AbortController()
  const refs = createRuntime(journal, vi.fn(), () => 'u', () => ({ projectId: 'p', threadId: 't', signal })).assets()
  for (let i = 0; i < 14; i++) refs.bind(() => ({ ...image, assetId: `item${i}` }))
  refs.remove('item1')
  const first = refs.page(0)
  expect(first.more).toBe(true)
  expect(first.items).toHaveLength(12)
  expect(first.items[0]).toEqual({ projectId: 'p', assetId: 'item0', storage: 'images', storageId: 'h' })
  expect(refs.page(1)).toEqual({ more: false, items: [{ ...first.items[0], assetId: 'item13' }] })
})

it('holds source and cover protection across overlapping deletes and journal reopen', () => {
  const { beginDelete, finishDelete } = load('../../../electron/workbench/media/retention.cjs')
  const { signal } = new AbortController()
  const refs = () => createRuntime(journal, vi.fn(), () => 'u', () => ({ projectId: 'p', threadId: 't', signal })).assets()
  const first = beginDelete(file, 'images', 'h', 1)
  const second = beginDelete(file, 'images', null, 1)
  expect(first).toBeTruthy()
  expect(() => refs().bind(() => image)).toThrow('deletion')
  expect(() => refs().bind(() => video)).toThrow('deletion')
  expect(finishDelete(second, 2)).toBe(false)
  expect(finishDelete(second, 1)).toBe(true)
  expect(finishDelete(second, 1)).toBe(false)
  journal.close()
  journal = openJournal(file)
  expect(() => refs().bind(() => image)).toThrow('deletion')
  expect(refs().bind(() => video)).toBe(true)
  expect(beginDelete(file, 'media', 'c', 1)).toBeNull()
  expect(finishDelete(first, 1)).toBe(true)
  const cover = beginDelete(file, 'media', 'other', 1)
  expect(() => refs().bind(() => ({ ...video, assetId: 'other', coverId: 'other' }))).toThrow('deletion')
  expect(refs().bind(() => image)).toBe(true)
  expect(finishDelete(cover, 1)).toBe(true)
  expect(beginDelete(file, 'images', null, 1)).toBeNull()
})

it('reserves an offline approval once across two journal handles and refuses a changed or revoked action', () => {
  journal.start(request, payload)
  const db = new DatabaseSync(file)
  const other = openJournal(file)
  const controller = new AbortController()
  const scope = (source = journal, owner = 'u') => source.assets(() => owner,
    () => ({ projectId: 'p', threadId: 't', signal: controller.signal }))
  const job = { runId: 'a', toolCallId: 'first', ordinal: 0, approvedActionId: 'one', requestRevision: 'v1',
    mediaModelId: 'video', adapter: 'offline', priceRevision: 'p1', costMilli: 600 }
  try {
    db.exec(`INSERT INTO media_run_budgets VALUES ('a',1000)`)
    const approve = db.prepare(`INSERT INTO media_approvals VALUES ('a',?,0,'video','offline','v1','p1',600,NULL)`)
    approve.run('one')
    approve.run('two')
    const first = scope().reserveMedia(job)
    expect(first.created).toBe(true)
    expect(scope(other).reserveMedia({ ...job, toolCallId: 'retry' })).toEqual({ ...first, created: false })
    for (const change of [{ requestRevision: 'v2' }, { priceRevision: 'changed' }, { costMilli: 1 }, { mediaModelId: 'other' }, { ordinal: 1 }]) {
      expect(() => scope().reserveMedia({ ...job, ...change })).toThrow()
    }
    expect(() => scope(other, 'other').reserveMedia(job)).toThrow()
    const second = { ...job, toolCallId: 'second', approvedActionId: 'two' }
    expect(() => scope(other).reserveMedia(second)).toThrow('budget')
    db.exec(`UPDATE workbench_media SET status='unknown'`)
    expect(() => scope().reserveMedia(second)).toThrow('budget')
    db.exec(`UPDATE workbench_media SET status='done',heldMilli=0,chargedMilli=401`)
    expect(() => scope().reserveMedia(second)).toThrow('budget')
    db.exec(`UPDATE workbench_media SET chargedMilli=400`)
    db.exec(`UPDATE media_approvals SET revokedAt=1 WHERE approvedActionId='two'`)
    expect(() => scope().reserveMedia(second)).toThrow('approval')
    expect(scope().pendingMedia()).toEqual([])
    approve.run('three')
    const last = scope(other).reserveMedia({ ...second, approvedActionId: 'three' })
    expect(last.created).toBe(true)
    expect(scope().pendingMedia()).toMatchObject([{ mediaTaskId: last.mediaTaskId, heldMilli: 600, status: 'reserved' }])
    controller.abort()
    expect(() => scope(other).reserveMedia(second)).toThrow()
  } finally { other.close(); db.close() }
})

it('blocks another process during deletion and rejects a validation that spans a completed deletion', async () => {
  const { signal } = new AbortController()
  const refs = journal.assets(() => 'u', () => ({ projectId: 'p', threadId: 't', signal }))
  const { beginDelete, finishDelete } = load('../../../electron/workbench/media/retention.cjs')
  const token = beginDelete(file, 'images', 'h', 1)
  try {
    const child = load('node:child_process').spawnSync(process.execPath, ['-e', `
      const j = require('./electron/workbench/journal.cjs').openJournal(process.argv[1])
      const {signal} = new AbortController()
      const refs = j.assets(() => 'u', () => ({projectId:'p', threadId:'t', signal}))
      try { refs.bind(() => (${JSON.stringify(image)})); process.exitCode = 2 }
      catch (error) { if (!/deletion/.test(error.message)) throw error }
      finally { j.close() }
    `, file], { encoding: 'utf8', windowsHide: true, timeout: 10000 })
    expect(child.status, child.stderr).toBe(0)
  } finally { finishDelete(token, 1) }
  let resume!: (value: typeof image) => void
  const pending = refs.bind(() => new Promise(resolve => { resume = resolve }))
  const next = beginDelete(file, 'images', 'h', 1)
  expect(finishDelete(next, 1)).toBe(true)
  resume(image)
  await expect(pending).rejects.toThrow('deletion')
  expect(refs.list()).toEqual([])
  expect(await refs.bind(async () => image)).toBe(true)
})

it('recovers an abandoned deletion before a fresh verification and rejects stale tasks', async () => {
  const child = load('node:child_process').spawnSync(process.execPath, ['-e', `
    const retention = require('./electron/workbench/media/retention.cjs')
    if (!retention.beginDelete(process.argv[1], 'images', 'h', 1)) process.exitCode = 2
  `, file], { encoding: 'utf8', windowsHide: true, timeout: 10000 })
  expect(child.status, child.stderr).toBe(0)
  const controller = new AbortController()
  const refs = journal.assets(() => 'u', () => ({ projectId: 'p', threadId: 't', signal: controller.signal }))
  expect(() => refs.bind(image)).toThrow('verification')
  expect(refs.bind(() => image)).toBe(true)
  const result = refs.bind(async () => video)
  controller.abort()
  await expect(result).rejects.toThrow('Stale project')
})

it('only a fresh local selection restores a detached source and leaves the other project intact', async () => {
  const { signal } = new AbortController()
  const refs = (projectId: string, threadId = 't') => journal.assets(() => 'u', () => ({ projectId, threadId, signal }))
  const select = (project: string, thread?: string) => refs(project, thread).bindLocal('a', async () => image)
  expect(await select('p')).toEqual({ added: true, page: 0 })
  expect(await select('p', 'other')).toEqual({ added: false, page: 0 })
  await select('q')
  const pending = select('p')
  expect(refs('p').removeLocal('a')).toBe(true)
  await expect(pending).rejects.toThrow('expired')
  journal.close()
  journal = openJournal(file)
  expect(refs('p').bind(() => image)).toBe(false)
  expect(refs('p').list()).toEqual([])
  expect(refs('q').list()).toHaveLength(1)
  await expect(refs('p').bindLocal('a', async () => video)).rejects.toThrow('Invalid local')
  expect(await select('p', 'other')).toEqual({ added: true, page: 0 })
  expect(refs('p').list()[0].threadId).toBe('other')
})
