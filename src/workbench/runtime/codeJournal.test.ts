import { createRequire } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { projectFixture } from './projectFixture'

const load = createRequire(import.meta.url)
const { chooseProject } = load('../../../electron/workbench/projects.cjs')
const { projectFiles } = load('../../../electron/workbench/tools/files.cjs')
const { workspaceStorage } = load('../../../electron/workbench/workspaceStorage.cjs')
const { createJournal } = load('../../../electron/workbench/checkpoints.cjs')
const win = process.platform === 'win32' && process.arch === 'x64'

async function fixture() {
  const base = projectFixture('journal-test-')
  const root = join(base, 'example')
  mkdirSync(root)
  mkdirSync(join(base, 'state'))
  writeFileSync(join(root, 'app.js'), '// my changes\nconst one = 1\n')
  const db = new DatabaseSync(join(base, 'state', 'store.sqlite'))
  onTestFinished(() => { db.close(); rmSync(base, { recursive: true, force: true }) })
  const crypto = { encryptString: (s: string) => Buffer.from(s).reverse(), decryptString: (s: Buffer) => Buffer.from(s).reverse().toString() }
  const open = (key = 'test-login', project = 'p', task = 't', current = files) =>
    workspaceStorage(db, crypto, { origin: 'site', profileId: 'id' }, key).codeJournal(project, task, current)
  const select = async () => projectFiles(await chooseProject({ showOpenDialog: async () => ({ canceled: false, filePaths: [root] }) }, join(base, 'state')))
  const files = await select()
  const edit = async (find: string, replace: string) => files.propose({ path: 'app.js', version: (await files.read('app.js')).version, find, replace })
  return { db, root, files, select, open, edit }
}

it.runIf(win)('seals before writing and after verification, groups consecutive own edits, undoes only the same project/task/run', async () => {
  const { open, select, edit, db, root, files } = await fixture()
  const proposal = await edit('= 1', '= 2')
  const journal = open()
  const apply = files.apply
  files.apply = async (change: unknown) => {
    expect((await open().review()).changes[0].status).toBe('unknown')
    return apply(change)
  }
  await journal.apply('r', 'tool1', proposal)
  await expect(journal.apply('r', 'tool1', proposal)).rejects.toThrow()
  await journal.apply('r', 'tool2', await edit('= 2', '= 3'))
  const restored = open(undefined, 'p', 't', await select())
  const { changes } = await restored.review()
  expect(changes).toMatchObject([{ path: 'app.js', runId: 'r', status: 'ready', diff: expect.stringContaining('+const one = 3') }])
  expect(changes[0].diff).toContain('-const one = 1')
  expect(JSON.stringify(changes)).not.toContain('afterVersion')
  for (const other of [open('other'), open(undefined, 'q'), open(undefined, 'p', 'other'), open(undefined, 'p', 't', { ...files, rootId: 'other' })])
    expect((await other.review()).changes).toHaveLength(0)
  for (const row of db.prepare('SELECT * FROM workspace_code').all())
    expect(Buffer.from(row.sealed as Uint8Array).toString()).not.toContain('my changes')
  await expect(restored.undo('wrong', [changes[0].id])).rejects.toThrow()
  expect(readFileSync(join(root, 'app.js'), 'utf8')).toContain('= 3')
  expect(await restored.undo('r', [changes[0].id])).toMatchObject([{ status: 'undone' }])
  expect(readFileSync(join(root, 'app.js'), 'utf8')).toBe(proposal.before)
  expect((await open().review()).changes[0].status).toBe('undone')
  await expect(restored.undo('r', [changes[0].id])).rejects.toThrow()
}, 30000)

it.runIf(win)('keeps human edits in a dirty project, removing only the safe new file in a partial undo', async () => {
  const { open, root, files, edit } = await fixture()
  const journal = open()
  await journal.apply('r', 'tool1', await edit('= 1', '= 2'))
  await journal.apply('r', 'tool2', await files.propose({ path: 'extra.js', version: 'new', find: '', replace: 'added' }))
  const ids = (await journal.review()).changes.map((c: {id:string}) => c.id)
  writeFileSync(join(root, 'app.js'), 'manual after')
  const rows = await journal.undo('r', ids)
  expect(rows.map((r:{status:string}) => r.status).sort()).toEqual(['conflict', 'undone'])
  expect(readFileSync(join(root, 'app.js'), 'utf8')).toBe('manual after')
  expect(existsSync(join(root, 'extra.js'))).toBe(false)
  expect((await open().review()).changes).toContainEqual(expect.objectContaining({ path: 'app.js', status: 'conflict' }))
}, 20000)

it('marks interruptions as unknown without replaying an unverified file edit or command', async () => {
  const { open, files, edit } = await fixture()
  const journal = open()
  files.apply = async () => { throw Error('interrupted') }
  await expect(journal.apply('r', 'a', await edit('1', '2'))).rejects.toThrow()
  journal.beginCommand('r', 'b', { program: 'node', args: ['--test'] })
  expect((await open().review())).toMatchObject({ changes: [{ status: 'unknown' }], commands: [{ status: 'unknown', args: ['--test'] }] })
  expect(() => open().beginCommand('r', 'b', { program: 'node', args: ['--test'] })).toThrow()
  expect(() => journal.beginCommand('r', 'c', { program: 'node', args: ['test-login'] })).toThrow()
})

it.runIf(win)('discards a cancelled proposal before launch and leaves a cancelled undo available for a new confirmation', async () => {
  const { open, root, edit } = await fixture()
  const journal = open()
  const change = await edit('= 1', '= 2')
  let allowed = true
  const check = () => { if (!allowed) throw Error('STALE_PROFILE') }
  const pending = journal.apply('r', 'first', change, 'r', check)
  await new Promise<void>(resolve => setImmediate(resolve))
  allowed = false
  await expect(pending).rejects.toThrow('STALE_PROFILE')
  expect((await open().review()).changes).toHaveLength(0)
  expect(readFileSync(join(root, 'app.js'), 'utf8')).toBe(change.before)
  await expect(journal.apply('r', 'first', change)).rejects.toThrow()
  allowed = true
  await journal.apply('r', 'second', change, 'r', check)
  const { changes } = await journal.review()
  const undo = journal.undo('r', [changes[0].id], check)
  await new Promise<void>(resolve => setImmediate(resolve))
  allowed = false
  expect(await undo).toMatchObject([{ status: 'skipped' }])
  expect(readFileSync(join(root, 'app.js'), 'utf8')).toBe(change.after)
  expect((await open().review()).changes).toMatchObject([{ status: 'ready' }])
  expect(await journal.undo('r', [changes[0].id])).toMatchObject([{ status: 'undone' }])
  expect(readFileSync(join(root, 'app.js'), 'utf8')).toBe(change.before)
}, 30000)

it('retains the whole change list and command history when the combined diff exceeds the display budget', async () => {
  const { open, files } = await fixture()
  files.apply = async () => 'verified'
  files.read = async () => ({ version: 'verified' })
  files.restore = async () => {}
  const journal = open()
  const command = journal.beginCommand('r', 'first', { program: 'node', args: ['--test'] })
  for (let i = 0; i < 10; i++) {
    const body = 'a'.repeat(30000)
    await journal.apply('r', `call-${i}`, { path: `${i}.txt`, version: 'original', before: body + '1', after: body + '2' })
  }
  const { changes, commands } = await journal.review()
  expect(changes).toHaveLength(10)
  expect(commands).toMatchObject([{ id: command }])
  expect(changes.at(-1)).toMatchObject({ status: 'ready', deferred: true, diff: '', added: 1, removed: 1 })
  const { id } = changes.at(-1)
  expect(journal.diff(id).diff).toContain('+' + 'a'.repeat(30000) + '2')
  expect(() => journal.diff(command)).toThrow()
  expect(() => open('other').diff(id)).toThrow()
  expect(await journal.undo('r', [id])).toMatchObject([{ status: 'undone' }])
})

it('compacts superseded bodies without losing replay protection or the original undo point', async () => {
  const { open, files, db } = await fixture()
  const journal = open()
  let version = '0'
  files.apply = async () => (version = String(Number(version) + 1))
  files.read = async () => ({ version })
  const change = () => ({ path: 'example.js', version, before: 'a'.repeat(10000) + version,
    after: 'a'.repeat(10000) + (Number(version) + 1) })
  await journal.apply('r', 'first', change())
  for (let i = 0; i < 10; i++) await journal.apply('r', `tool-${i}`, change())
  expect(db.prepare('SELECT SUM(length(sealed)) AS bytes FROM workspace_code').get()!.bytes).toBeLessThan(40000)
  await expect(journal.apply('r', 'first', change())).rejects.toThrow()
  expect(version).toBe('11')
  const { changes } = await journal.review()
  expect(changes).toHaveLength(1)
  expect(changes[0].diff).toContain('-' + 'a'.repeat(10000) + '0')
})

it('enforces the history limit before a mutation and retains room to undo a confirmed edit', async () => {
  const { db, files } = await fixture()
  let applied = 0
  files.apply = async () => { applied++; return 'verified' }
  files.read = async () => ({ version: 'verified' })
  files.restore = async () => {}
  const journal = createJournal({ db, ref: 'ref', key: 'secret', files, maxBytes: 12000,
    seal: (text: string) => Buffer.from(text), unseal: (bytes: Uint8Array) => Buffer.from(bytes).toString() })
  await journal.apply('r', 'first', { path: 'one.txt', before: '', after: 'A'.repeat(6000), version: 'new' })
  const next = { path: 'two.txt', before: '', after: 'B'.repeat(6000), version: 'new' }
  await expect(journal.apply('r', 'second', next)).rejects.toThrow('CODE_HISTORY_LIMIT')
  expect(() => journal.beginCommand('r', 'test', { program: 'node', args: ['--test'] })).toThrow('CODE_HISTORY_LIMIT')
  expect(applied).toBe(1)
  const { changes } = await journal.review()
  expect(await journal.undo('r', [changes[0].id])).toMatchObject([{ status: 'undone' }])
})

it.each(['check', 'write'])('reports completed and untouched files if %s fails midway through undo', async reason => {
  const { open, files, db } = await fixture()
  const journal = open()
  files.apply = async () => 'verified'
  files.read = async () => ({ version: 'verified' })
  const restored: string[] = []
  files.restore = async (item: {path:string}) => { restored.push(item.path) }
  for (const path of ['one', 'two', 'three']) {
    await journal.apply('run', path, await files.propose({ path, version: 'new', find: '', replace: path }))
  }
  const ids = (await journal.review()).changes.map((c: {id:string}) => c.id)
  if (reason === 'write') db.exec(`CREATE TRIGGER stop_claim BEFORE UPDATE ON workspace_code
    WHEN OLD.id='${ids[1]}' BEGIN SELECT RAISE(FAIL, 'disk full'); END`)
  const result = await journal.undo('run', ids, () => {
    if (reason === 'check' && restored.length === 1) throw Error('STALE_PROFILE')
  })
  expect(restored).toEqual(['three'])
  expect(result).toEqual([
    { path: 'three', id: ids[0], status: 'undone' },
    { path: 'two', id: ids[1], status: 'skipped' },
    { path: 'one', id: ids[2], status: 'skipped' },
  ])
})

it('reconciles an unacknowledged replacement from disk without granting undo or replay', async () => {
  const { root, files, open, edit, select } = await fixture()
  const args = { path: 'app.js', find: '= 1', replace: '= 1\n' + 'x'.repeat(10000) }
  const proposal = await edit(args.find, args.replace)
  files.apply = async () => {
    writeFileSync(join(root, args.path), proposal.after)
    throw Error('CODE_WRITE_UNKNOWN')
  }
  await expect(open().apply('r', 'c', proposal, 'group', undefined, false, args)).rejects.toThrow('CODE_WRITE_UNKNOWN')
  const reopened = open('test-login', 'p', 't', await select())
  const guard = reopened.recovery('group')
  await expect(guard.guard(args)).resolves.toEqual({ skip: true, status: 'matchesUnconfirmed' })
  expect((await reopened.review()).changes[0].status).toBe('unknown')
  writeFileSync(join(root, args.path), 'manual')
  await expect(guard.guard(args)).rejects.toThrow('CODE_REPLAY_CONFLICT')
  await expect(guard.guard({ ...args, replace: 'different' })).resolves.toMatchObject({ confirm: true })
  await expect(reopened.recovery('next').guard(args)).resolves.toEqual({})
})

it.runIf(win)('matches prior host actions across call IDs, respecting cwd, uncertainty and subsequent edits', async () => {
  const { open, edit } = await fixture()
  const journal = open()
  const cmd = { program: 'npm', args: ['run', 'build'], hostAction: 'run', cwd: '.', port: 0 }
  const id = journal.beginCommand('one', 'first', cmd, 'group')
  expect(open().recovery('group').command(cmd)).toMatchObject({ status: 'unknown', skip: false })
  journal.finishCommand(id, { exitCode: 0 })
  const prior = open().recovery('group')
  expect(prior.command({ ...cmd, cwd: '' })).toMatchObject({ status: 'succeeded', skip: true })
  expect(prior.command({ ...cmd, cwd: 'pkg' })).toBeUndefined()
  expect(open().recovery('other').command(cmd)).toBeUndefined()
  await journal.apply('one', 'edit', await edit('= 1', '= 2'), 'group')
  expect(open().recovery('group').command(cmd)).toBeUndefined()
  const git = { ...cmd, program: 'git', args: ['commit', '-m', 'once'] }
  journal.finishCommand(journal.beginCommand('two', 'a', git, 'group'), { exitCode: 0, timedOut: true })
  expect(open().recovery('group').command(git)).toMatchObject({ status: 'unknown', skip: false })
  journal.finishCommand(journal.beginCommand('two', 'b', git, 'group'), { exitCode: 1 })
  expect(open().recovery('group').command(git)).toMatchObject({ status: 'failed', skip: false })
})
