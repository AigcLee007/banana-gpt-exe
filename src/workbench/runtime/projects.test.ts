import { createRequire } from 'node:module'
import { EventEmitter } from 'node:events'
import { linkSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, parse } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const load = createRequire(import.meta.url)
const { chooseProject, createProjectSelection } = load('../../../electron/workbench/projects.cjs')
let base: string, root: string, sibling: string, userData: string
beforeEach(() => {
  base = realpathSync.native(mkdtempSync(join(process.cwd(), 'scope-test-')))
  root = join(base, 'project')
  sibling = join(base, 'project-other')
  userData = join(base, 'private')
  for (const dir of [root, sibling, userData, join(root, '.ssh')]) mkdirSync(dir)
  for (const dir of [root, sibling]) writeFileSync(join(dir, 'a.txt'), 'test')
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

it.each(['switch', 'stop', 'logout'])('invalidates a pending approval on %s with real project metadata', async reason => {
  const { createRuntime } = load('../../../electron/workbench/runtime.cjs')
  const { createConnection } = load('../../../electron/workbench/connection.cjs')
  const { createAuthorization } = load('../../../electron/workbench/authorization.cjs')
  const connection = createConnection({
    vault: { latest: () => ({ credentialRef: 'acct' }), forget: vi.fn() },
    revoke: vi.fn(),
  })
  const runtime = createRuntime({ start: vi.fn(), append: vi.fn() }, vi.fn(), connection.principal)
  runtime.start({ runId: 'run' })
  const lifetime = { runSignal: runtime.runSignal('run'), accountSignal: connection.accountSignal() }
  const dialog = { showOpenDialog: vi.fn(async () => ({ canceled: false, filePaths: [root] })) }
  try {
    const selection = createProjectSelection({ dialog, userData, ...lifetime })
    const chosen = await selection.choose()
    const contents = Object.assign(new EventEmitter(), { id: 1, isDestroyed: () => false })
    const auth = createAuthorization({
      ...lifetime, ...chosen, contents, runId: 'run',
      sandboxLease: { authorize: () => true, close() {} },
      getState: () => ({
        projectId: chosen.project.projectId, accountId: connection.principal(),
        mode: 'code', permission: 'default', modelId: 'mock',
        gates: { workspace: true, account: true, model: true, system: true, budget: true, sandbox: true },
      }),
    })
    const call = { toolCallId: 'id', tool: 'patch', patch: 'edit', path: 'a.txt' }
    const { approvalId } = auth.check(call)
    expect(approvalId).toBeTruthy()
    if (reason === 'stop') runtime.cancelActive()
    if (reason === 'logout') connection.disconnect()
    if (reason === 'switch') {
      dialog.showOpenDialog.mockResolvedValueOnce({ canceled: true, filePaths: [] })
      expect(await selection.choose()).toBeNull()
      expect(chosen.projectSignal.aborted).toBe(false)
      dialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [sibling] })
      const replacement = await selection.choose()
      expect(replacement.project.projectId).not.toBe(chosen.project.projectId)
      expect(replacement.project.inspect('a.txt')).toBeTruthy()
    }
    expect(chosen.projectSignal.aborted).toBe(true)
    expect(chosen.project.inspect('a.txt')).toBeNull()
    expect(auth.resolve({ approvalId, runId: 'run', decision: 'accept' }, call)).toBe(false)
    expect(contents.eventNames()).toEqual([])
  } finally {
    runtime.cancelActive()
  }
})

it('discards out-of-order and post-cancellation dialog results', async () => {
  const run = new AbortController()
  const dialog = { showOpenDialog: vi.fn(async () => ({ canceled: false, filePaths: [root] })) }
  const selection = createProjectSelection({
    dialog, userData, runSignal: run.signal, accountSignal: new AbortController().signal,
  })
  const older = selection.choose()
  const newer = selection.choose()
  expect(await older).toBeNull()
  const chosen = await newer
  expect(chosen.project.inspect('a.txt')).toBeTruthy()
  const last = selection.choose()
  run.abort()
  expect(await last).toBeNull()
  expect(await selection.choose()).toBeNull()
  expect(dialog.showOpenDialog).toHaveBeenCalledTimes(3)
})

function select(path = root, canceled = false) {
  const dialog = { showOpenDialog: vi.fn(async () => ({ canceled, filePaths: [path] })) }
  return chooseProject(dialog, userData)
}

it('only accepts one chosen directory and keeps its path private', async () => {
  expect(await select(root, true)).toBeNull()
  const dialog = { showOpenDialog: vi.fn(async () => ({ canceled: false, filePaths: [root, sibling] })) }
  expect(await chooseProject(dialog, userData)).toBeNull()
  expect(dialog.showOpenDialog).toHaveBeenCalledWith({ properties: ['openDirectory'] })
  for (const path of [parse(base).root, base, userData, join(root, '.ssh'), join(root, 'a.txt')]) {
    expect(await select(path)).toBeNull()
  }
  const scope = await select()
  expect(scope.projectId).toBeTruthy()
  expect(JSON.stringify(scope)).not.toContain('scope-test-')
  expect(scope.inspect('a.txt')).toBeTruthy()
  scope.revoke()
  expect(scope.inspect('a.txt')).toBeNull()
})

it('denies ambiguous, sensitive and out-of-project targets, including links', async () => {
  for (const path of ['.env.local', '.npmrc', 'key.pem', '.ssh/key']) writeFileSync(join(root, path), 'secret')
  symlinkSync(sibling, join(root, 'alias'), 'junction')
  linkSync(join(sibling, 'a.txt'), join(root, 'copy'))
  expect(await select(join(root, 'alias'))).toBeNull()
  const scope = await select()
  for (const path of ['../project-other/a.txt', '..\\project-other\\a.txt', join(sibling, 'a.txt'),
    'a.txt:stream', 'a.txt.', 'a.txt ', 'C:a.txt', 'NUL', 'alias/a.txt', 'copy', 'missing',
    '.env.local', '.npmrc', 'key.pem', '.ssh/key']) {
    expect(scope.inspect(path), path).toBeNull()
  }
})

it('rechecks the file, its parent and the selected directory before use', async () => {
  const dir = join(root, 'src')
  mkdirSync(dir)
  const file = join(dir, 'a.txt')
  writeFileSync(file, 'first')
  const scope = await select()
  const version = scope.inspect('src/a.txt')
  expect(version).toBeTruthy()
  expect(scope.matches('src/a.txt', version)).toBe(true)
  renameSync(file, join(root, 'old'))
  writeFileSync(file, 'first')
  expect(scope.matches('src/a.txt', version)).toBe(false)
  renameSync(dir, join(root, 'saved'))
  symlinkSync(sibling, dir, 'junction')
  expect(scope.inspect('src/a.txt')).toBeNull()
  renameSync(root, join(base, 'moved'))
  mkdirSync(root)
  writeFileSync(join(root, 'a.txt'), 'test')
  expect(scope.inspect('a.txt')).toBeNull()
})

it('previews only ordinary top-level names and types, excluding private and linked entries', async () => {
  mkdirSync(join(root, '源码'))
  writeFileSync(join(root, '源码', 'nested.txt'), 'private')
  for (const name of ['.env', '.private', 'credentials.json', 'secret.pem', 'fake\u202etxt']) {
    writeFileSync(join(root, name), 'private')
  }
  symlinkSync(sibling, join(root, 'external'), 'junction')
  linkSync(join(sibling, 'a.txt'), join(root, 'linked.txt'))
  const scope = await select()
  expect(await scope.preview()).toEqual({ truncated: false, entries: [
    { name: '源码', kind: 'folder' }, { name: 'a.txt', kind: 'file' },
  ] })
  for (let i = 0; i < 50; i++) writeFileSync(join(root, `item${i}`), '')
  const result = await scope.preview()
  expect(result.entries).toHaveLength(50)
  expect(result.truncated).toBe(true)
  expect(result.limit).toBe('display')
})

it('distinguishes a partial scan from a complete empty directory', async () => {
  const scope = await select()
  for (let i = 0; i < 250; i++) writeFileSync(join(root, `.hidden-${i}`), '')
  const result = await scope.preview()
  expect(result).toMatchObject({ truncated: true, limit: 'scan' })
  expect(result.entries.every((e: { name: string }) => e.name === 'a.txt')).toBe(true)
})

it('bounds preview in a large directory and reports complete results at exactly 50 entries', async () => {
  const scope = await select()
  for (let i = 1; i < 50; i++) writeFileSync(join(root, `item-${i}`), '')
  expect((await scope.preview()).truncated).toBe(false)
  for (let i = 50; i < 1000; i++) writeFileSync(join(root, `item-${i}`), '')
  const large = await scope.preview()
  expect(large.entries).toHaveLength(50)
  expect(large.limit).toBe('display')
})

it.each(['link', 'edit', 'replace'])('discards the preview when a listed file changes before delivery (%s)', async action => {
  const scope = await select()
  const fs = load('node:fs') as typeof import('node:fs')
  const close: () => Promise<void> = fs.Dir.prototype.close
  const file = join(root, 'a.txt')
  let changed = false
  const hook = vi.spyOn(fs.Dir.prototype, 'close').mockImplementationOnce(async function (this: import('node:fs').Dir) {
    await close.call(this)
    if (action === 'link') linkSync(file, join(sibling, 'alias'))
    else if (action === 'edit') writeFileSync(file, 'changed')
    else {
      renameSync(file, join(sibling, 'previous'))
      writeFileSync(file, 'replacement')
    }
    changed = true
  })
  try {
    await expect(scope.preview()).rejects.toThrow('PROJECT_UNAVAILABLE')
    expect(changed).toBe(true)
    expect(scope.inspect('a.txt')).toBeNull()
    await expect(scope.preview()).rejects.toThrow('PROJECT_UNAVAILABLE')
  } finally { hook.mockRestore() }
})

it('rejects a swapped root and never reuses the revoked preview', async () => {
  const scope = await select()
  const moved = join(base, 'moved')
  renameSync(root, moved)
  renameSync(sibling, root)
  await expect(scope.preview()).rejects.toThrow('PROJECT_UNAVAILABLE')
  renameSync(root, sibling)
  renameSync(moved, root)
  await expect(scope.preview()).rejects.toThrow('PROJECT_UNAVAILABLE')
})

it('revokes the scope permanently if the project disappears even temporarily', async () => {
  const scope = await select()
  const moved = join(base, 'moved')
  renameSync(root, moved)
  expect(scope.inspect('a.txt')).toBeNull()
  renameSync(moved, root)
  expect(scope.inspect('a.txt')).toBeNull()
})

it('rejects pending approval when a file changes in place', async () => {
  const { createApprovals } = createRequire(import.meta.url)('../../../electron/workbench/approval.cjs')
  const scope = await select()
  const queue = createApprovals()
  const gates = {
    project: true, workspace: true, account: true, model: true,
    system: true, budget: true, sandbox: true,
  }
  const snapshot = () => ({
    runId: 'r', windowId: 1, toolCallId: 't', accountId: 'u', projectId: scope.projectId,
    mode: 'code', tool: 'patch', permission: 'default', args: '{"file":"a.txt","append":"!"}',
    targetVersion: scope.inspect('a.txt'),
  })
  const approvalId = queue.request(snapshot(), gates)
  expect(approvalId).toBeTruthy()
  writeFileSync(join(root, 'a.txt'), 'updated')
  expect(queue.resolve({ approvalId, runId: 'r', decision: 'accept' }, snapshot(), gates)).toBe(false)
})

it.each(['switch', 'archive', 'reopen', 'failed-save', 'logout'])('retires the selected folder and pending dialog on %s', async reason => {
  const { createConnection } = load('../../../electron/workbench/connection.cjs')
  const data = { active: 'a', projects: [{ id: 'one', name: '项目一' }, { id: 'two', name: '项目二' }],
    tasks: [{ id: 'a', project: 'one', turns: [], draft: '' }, { id: 'b', project: 'two', turns: [], draft: '' }] }
  const storage = { read: () => data, write: vi.fn() }
  const connection = createConnection({ vault: { latest: () => ({ persistent: true, credentialRef: 'acct' }),
    workspace: () => storage, forget: vi.fn() }, revoke: vi.fn() })
  const { session } = connection.openWorkspace()
  const dialog = { showOpenDialog: vi.fn(async () => ({ canceled: false, filePaths: [root] })) }
  const options = { dialog, userData, runSignal: new AbortController().signal }
  expect(() => connection.projectSelection(session, 'b', options)).toThrow('STALE_PROFILE')
  expect(dialog.showOpenDialog).not.toHaveBeenCalled()
  const selection = connection.projectSelection(session, 'a', options)
  const grant = await selection.choose()
  connection.saveWorkspace(session, { ...data, projects: data.projects.map(p => ({ ...p, pinned: true })) })
  expect(grant.project.inspect('a.txt')).toBeTruthy()
  const pending = selection.choose()
  if (reason === 'logout') connection.disconnect()
  else if (reason === 'reopen') connection.openWorkspace()
  else if (reason === 'failed-save') {
    storage.write.mockImplementationOnce(() => { throw Error('full') })
    expect(() => connection.saveWorkspace(session, { ...data, active: 'b' })).toThrow('full')
  } else {
    connection.saveWorkspace(session, { ...data, active: 'b', projects: data.projects.map(p => ({ ...p, archived: reason === 'archive' && p.id === 'one' })) })
  }
  expect(await pending).toBeNull()
  expect(grant.projectSignal.aborted).toBe(true)
  expect(grant.project.inspect('a.txt')).toBeNull()
  expect(await selection.choose()).toBeNull()
  expect(() => connection.projectSelection(session, 'a', options)).toThrow('STALE_PROFILE')
})

it.each(['release', 'leave', 'invalidate', 'close'])('folder picker returns opaque selection metadata and rejects a late result on %s', async reason => {
  const { createConnection } = load('../../../electron/workbench/connection.cjs')
  const data = { active: 'a', tasks: [{ id: 'a', project: 'one' }] }
  const dialog = { showOpenDialog: vi.fn(async () => ({ canceled: false, filePaths: [root] })) }
  const connection = createConnection({ vault: { latest: () => ({ persistent: true, credentialRef: 'acct' }),
    workspace: () => ({ read: () => data }), close: vi.fn() }, revoke: vi.fn(), folder: { dialog, userData } })
  const { session } = connection.openWorkspace()
  await expect(connection.chooseProject(session, 'b')).rejects.toThrow('STALE_PROFILE')
  expect(dialog.showOpenDialog).not.toHaveBeenCalled()
  expect(await connection.chooseProject(session, 'a')).toEqual({ label: 'project', selection: expect.any(String),
    writable: expect.any(Boolean), terminal: expect.any(Boolean) })
  await expect(connection.previewProject(session, 'b')).rejects.toThrow('STALE_PROFILE')
  expect((await connection.previewProject(session, 'a')).entries).toEqual([{ name: 'a.txt', kind: 'file' }])
  const preview = connection.previewProject(session, 'a')
  connection.releaseProject(session, 'a')
  await expect(preview).rejects.toThrow('PROJECT_UNAVAILABLE')
  await expect(connection.previewProject(session, 'a')).rejects.toThrow('PROJECT_UNAVAILABLE')
  await connection.chooseProject(session, 'a')
  dialog.showOpenDialog.mockResolvedValueOnce({ canceled: true, filePaths: [] })
  expect(await connection.chooseProject(session, 'a')).toBeNull()
  dialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [userData] })
  await expect(connection.chooseProject(session, 'a')).rejects.toThrow('PROJECT_UNAVAILABLE')
  const late = connection.chooseProject(session, 'a')
  if (reason === 'release') connection.releaseProject(session, 'a')
  else if (reason === 'leave') connection.leaveWorkspace(session)
  else connection[reason]()
  await expect(late).rejects.toThrow('STALE_PROFILE')
  if (reason !== 'release') await expect(connection.chooseProject(session, 'a')).rejects.toThrow('STALE_PROFILE')
})
