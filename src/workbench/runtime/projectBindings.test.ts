import { createRequire } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import { projectFixture } from './projectFixture'

const load = createRequire(import.meta.url)
const { createConnection } = load('../../../electron/workbench/connection.cjs')
const { workspaceStorage } = load('../../../electron/workbench/workspaceStorage.cjs')

function fixture() {
  const db = new DatabaseSync(':memory:')
  const base = projectFixture('folder-binding-')
  onTestFinished(() => { db.close(); rmSync(base, { recursive: true, force: true }) })
  const root = join(base, '本地项目'), other = join(base, '其他项目'), userData = join(base, 'state')
  for (const dir of [root, other, userData]) mkdirSync(dir)
  for (const dir of [root, other]) writeFileSync(join(dir, 'index.js'), dir === root ? 'first' : 'second')
  const dialog = { showOpenDialog: vi.fn(async () => ({ canceled: false, filePaths: [root] })) }
  const store = (key = 'first-key') => workspaceStorage(db, {
    encryptString: (s: string) => Buffer.from(s).reverse(), decryptString: (b: Buffer) => Buffer.from(b).reverse().toString(),
  }, { origin: 'site', profileId: 'test' }, key)
  const data = { active: 'a', projects: [{ id: 'one', name: '项目一' }, { id: 'two', name: '项目二' }],
    tasks: ['a', 'b', 'c'].map(id => ({ id, project: id === 'c' ? 'two' : 'one', turns: [], draft: '' })) }
  store().write(data)
  store('other-key').write(data)
  const open = (key = 'first-key') => {
    const conn = createConnection({ vault: { latest: () => ({ persistent: true, credentialRef: key }),
      resolve: () => key, workspace: () => store(key) }, folder: { dialog, userData } })
    const opened = conn.openWorkspace()
    const { session } = opened
    const choose = (id = 'a') => conn.chooseProject(session, id)
    const restore = (id = 'a') => conn.restoreProject(session, id)
    const read = (task: string, selection: string) => conn.codeView(session, task, { kind: 'read', path: 'index.js', offset: 0, selection })
    const activate = (active: string) => conn.saveWorkspace(session, { ...data, active })
    return { conn, session, opened, choose, restore, activate, read }
  }
  return { db, open, base, root, other, dialog, data }
}

it('remembers the physical folder per project across tasks and restarts with a fresh capability each time', async () => {
  const { open, db, dialog, root, other } = fixture()
  const first = open()
  expect(await first.restore()).toBeNull()
  const picked = await first.choose()
  first.activate('b')
  const next = await first.restore('b')
  expect(next.label).toBe('本地项目')
  expect(next.selection).not.toBe(picked.selection)
  await expect(first.read('b', picked.selection)).rejects.toThrow()
  expect((await first.read('b', next.selection)).text).toBe('first')
  first.activate('c')
  expect(await first.restore('c')).toBeNull()
  dialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [other] })
  expect((await first.choose('c')).label).toBe('其他项目')
  first.activate('a')
  first.conn.leaveWorkspace(first.session)
  const second = open()
  const restored = await second.restore()
  expect(restored.selection).not.toBe(picked.selection)
  expect((await second.read('a', restored.selection)).text).toBe('first')
  expect(JSON.stringify([second.opened, restored])).not.toContain(JSON.stringify(root).slice(1, -1))
  const row = db.prepare('SELECT sealed FROM workspace_folders').get()!
  expect(Buffer.from(row.sealed as Uint8Array).includes('本地项目')).toBe(false)
  expect(await open('other-key').restore()).toBeNull()
  second.activate('c')
  expect((await second.read('c', (await second.restore('c')).selection)).text).toBe('second')
  expect(dialog.showOpenDialog).toHaveBeenCalledTimes(2)
})

it('reopens an existing folder from the sidebar and binds a new one only after saving its new project', async () => {
  const { open, data, other, dialog } = fixture()
  const { conn, choose, session, restore } = open()
  await choose()
  expect(await conn.openFolderProject(session, 'a')).toEqual({ id: 'one', label: '本地项目' })
  dialog.showOpenDialog.mockResolvedValueOnce({ canceled: true, filePaths: [] })
  expect(await conn.openFolderProject(session, 'a')).toBeNull()
  dialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [other] })
  const folder = await conn.openFolderProject(session, 'a')
  expect(folder.label).toBe('其他项目')
  expect((await restore()).label).toBe('本地项目')
  conn.saveWorkspace(session, { ...data, active: 'd', projects: [{ id: folder.id, name: folder.label }, ...data.projects],
    tasks: [{ id: 'd', project: folder.id, draft: '', turns: [] }, ...data.tasks] })
  expect((await restore('d')).label).toBe('其他项目')
  expect((await open().restore('d')).label).toBe('其他项目')
})

it('persists the project read switch, rotates stale selections and forgets only an explicitly unbound project', async () => {
  const { open } = fixture()
  const { conn, session, choose, read } = open()
  const { selection } = await choose()
  const paused = await conn.setProjectReading(session, 'a', { selection, enabled: false })
  expect(paused.paused).toBe(true)
  await expect(read('a', selection)).rejects.toThrow()
  expect((await read('a', paused.selection)).text).toBe('first')
  const next = open()
  const restored = await next.restore()
  expect(restored.paused).toBe(true)
  const enabled = await next.conn.setProjectReading(next.session, 'a', { selection: restored.selection, enabled: true })
  expect(enabled.paused).toBeFalsy()
  next.conn.releaseProject(next.session, 'a')
  await expect(next.read('a', enabled.selection)).rejects.toThrow()
  expect(await open().restore()).toBeNull()
})

it('never silently opens a replacement at the saved path or accepts a late folder selection', async () => {
  const { open, root, base } = fixture()
  const first = open()
  await first.choose()
  const pending = first.conn.openFolderProject(first.session, 'a')
  first.activate('c')
  await expect(pending).rejects.toThrow('STALE_PROFILE')
  expect(await first.restore('c')).toBeNull()
  first.activate('a')
  renameSync(root, join(base, 'old'))
  mkdirSync(root)
  writeFileSync(join(root, 'index.js'), 'different')
  await expect(open().restore()).rejects.toThrow('PROJECT_UNAVAILABLE')
  expect(await open().restore()).toBeNull()
})
