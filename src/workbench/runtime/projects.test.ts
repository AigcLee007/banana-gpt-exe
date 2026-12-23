import { createRequire } from 'node:module'
import { linkSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, parse } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const { chooseProject } = createRequire(import.meta.url)('../../../electron/workbench/projects.cjs')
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
