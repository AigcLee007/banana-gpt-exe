import { createRequire } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'

const load = createRequire(import.meta.url)
const { chooseProject } = load('../../../electron/workbench/projects.cjs')
const { projectFiles } = load('../../../electron/workbench/tools/files.cjs')
const { workspaceStorage } = load('../../../electron/workbench/workspaceStorage.cjs')
const win = process.platform === 'win32' && process.arch === 'x64'

async function fixture() {
  const base = realpathSync.native(mkdtempSync(join(process.cwd(), 'journal-test-')))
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
