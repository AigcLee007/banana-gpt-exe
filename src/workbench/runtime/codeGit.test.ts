import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'

const load = createRequire(import.meta.url)
const { chooseProject } = load('../../../electron/workbench/projects.cjs')
const { projectFiles } = load('../../../electron/workbench/tools/files.cjs')
const { gitReview, patch } = load('../../../electron/workbench/tools/git.cjs')

async function fixture() {
  const base = realpathSync.native(mkdtempSync(join(process.cwd(), 'review-test-')))
  onTestFinished(() => rmSync(base, { recursive: true, force: true }))
  const root = join(base, '代码 项目')
  mkdirSync(root)
  mkdirSync(join(base, 'state'))
  const git = (...args: string[]) => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd: root, windowsHide: true })
  const file = (path: string, text: string) => writeFileSync(join(root, path), text)
  const project = await chooseProject({ showOpenDialog: async () => ({ canceled: false, filePaths: [root] }) }, join(base, 'state'))
  const files = projectFiles(project, 'private-key-value')
  const review = () => gitReview(project, files, 'private-key-value')
  return { git, root, file, review, project }
}

it('reviews HEAD, index, local and untracked text independently without modifying the real index or using local drivers', async () => {
  const { git, root, file, review } = await fixture()
  git('init', '-q')
  file('计算.js', 'old\nsame\n')
  file('gone.js', 'remove\n')
  file('.gitignore', 'ignored.js\n')
  git('add', '.')
  git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'base')
  file('计算.js', 'staged\nsame\n')
  git('add', '计算.js')
  file('计算.js', 'staged\nsame\nmanual\n')
  file('new file.js', 'created\n')
  file('ignored.js', 'ignored')
  file('.env', 'personal')
  file('private.js', 'private-key-value')
  file('data.bin', 'binary\0value')
  unlinkSync(join(root, 'gone.js'))
  git('config', 'core.fsmonitor', 'echo unexpected > invoked')
  git('config', 'diff.external', 'echo unexpected > invoked')
  const index = readFileSync(join(root, '.git', 'index'))
  const result = await review()
  expect(result.status).toBe('ready')
  expect(result.changes).toEqual(expect.arrayContaining([
    expect.objectContaining({ path: '计算.js', kind: 'staged', added: 1, removed: 1, diff: expect.stringContaining('-old\n+staged') }),
    expect.objectContaining({ path: '计算.js', kind: 'unstaged', added: 1, removed: 0, diff: expect.stringContaining('+manual') }),
    expect.objectContaining({ path: 'gone.js', kind: 'unstaged', added: 0, removed: 1 }),
    expect.objectContaining({ path: 'new file.js', kind: 'untracked', added: 1, removed: 0 }),
  ]))
  expect(JSON.stringify(result)).not.toMatch(/\.env|ignored\.js|personal|private-key-value|binary|review-test-/)
  expect(existsSync(join(root, 'invoked'))).toBe(false)
  expect(readFileSync(join(root, '.git', 'index')).equals(index)).toBe(true)
  file('计算.js', 'staged\nsame\n')
  expect((await review()).changes).not.toContainEqual(expect.objectContaining({ path: '计算.js', kind: 'unstaged' }))
}, 20000)

it('handles unborn HEAD and never climbs to a parent repo or follows a gitdir pointer', async () => {
  const { git, file, review, project } = await fixture()
  expect(await review()).toMatchObject({ status: 'none', changes: [] })
  file('.git', 'gitdir: ../outside')
  expect(await review()).toMatchObject({ status: 'unavailable', changes: [] })
  unlinkSync(join(project.directory().root, '.git'))
  git('init', '-q')
  file('new.js', 'line')
  git('add', 'new.js')
  expect((await review()).changes).toMatchObject([{ path: 'new.js', kind: 'staged', added: 1 }])
  project.revoke()
  await expect(review()).rejects.toThrow()
}, 15000)

it('shows bounded hunks for large source files and distinguishes the final newline', () => {
  const prefix = 'unchanged\n'.repeat(1200)
  const result = patch(prefix + 'a\nb\nc\nd', prefix + 'A\nb\nC\nd\n')
  expect(result).toMatchObject({ added: 3, removed: 3 })
  expect(result.diff).toContain('@@ -1198')
  expect(result.diff).toContain('No newline')
  expect(result.diff.length).toBeLessThan(500)
})
