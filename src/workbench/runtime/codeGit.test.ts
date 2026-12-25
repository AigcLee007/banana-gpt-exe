import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync,
  rmSync, symlinkSync, unlinkSync, utimesSync, writeFileSync,
} from 'node:fs'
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
    expect.objectContaining({ path: 'new file.js', kind: 'untracked', status: '?', added: 1, removed: 0 }),
  ]))
  expect(JSON.stringify(result)).not.toMatch(/\.env|ignored\.js|personal|private-key-value|binary|review-test-/)
  expect(existsSync(join(root, 'invoked'))).toBe(false)
  expect(readFileSync(join(root, '.git', 'index')).equals(index)).toBe(true)
  file('计算.js', 'staged\nsame\n')
  expect((await review()).changes).not.toContainEqual(expect.objectContaining({ path: '计算.js', kind: 'unstaged' }))
}, 20000)

it('keeps index deletions when an entire working directory disappears, including empty files', async () => {
  const { git, root, file, review } = await fixture()
  git('init', '-q')
  mkdirSync(join(root, 'src', 'sub', 'nested'), { recursive: true })
  file('src/sub/empty.js', '')
  file('src/sub/nested/old.js', 'base\n')
  git('add', '.')
  git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'base')
  file('src/sub/nested/old.js', 'base\nadded to index\n')
  git('add', '.')
  renameSync(join(root, 'src', 'sub'), join(root, '..', 'removed'))
  expect(git('diff', '--name-status').toString()).toBe('D\tsrc/sub/empty.js\nD\tsrc/sub/nested/old.js\n')
  const index = readFileSync(join(root, '.git', 'index'))
  expect(await review()).toMatchObject({
    status: 'ready', skipped: 0, truncated: false,
    changes: [
      { path: 'src/sub/nested/old.js', kind: 'staged', status: 'M', added: 1, removed: 0 },
      { path: 'src/sub/empty.js', kind: 'unstaged', status: 'D', added: 0, removed: 0 },
      { path: 'src/sub/nested/old.js', kind: 'unstaged', status: 'D', added: 0, removed: 2,
        diff: expect.stringContaining('-base\n-added to index') },
    ],
  })
  expect(existsSync(join(root, 'src', 'sub'))).toBe(false)
  expect(readFileSync(join(root, '.git', 'index'))).toEqual(index)
}, 15000)

it('skips replaced directories, unsafe targets and sensitive deletions', async () => {
  const { git, root, file, review } = await fixture()
  git('init', '-q')
  mkdirSync(join(root, 'src'))
  file('src/old.js', 'old project file\n')
  file('replaced.js', 'old file\n')
  file('hidden.js', 'private-key-value\n')
  git('add', '.')
  git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'base')
  renameSync(join(root, 'src'), join(root, '..', 'removed'))
  symlinkSync(join(root, '..', 'state'), join(root, 'src'), 'junction')
  unlinkSync(join(root, 'replaced.js'))
  mkdirSync(join(root, 'replaced.js'))
  unlinkSync(join(root, 'hidden.js'))
  const result = await review()
  expect(result).toMatchObject({ status: 'ready', changes: [] })
  expect(result.skipped).toBeGreaterThanOrEqual(3)
}, 15000)

it('compares CRLF checkouts to LF blobs under text attributes and automatic conversion without running filters', async () => {
  const { git, root, file, review } = await fixture()
  git('init', '-q')
  const original = 'first\r\nold\r\nlast\r\n'
  const edited = 'first\r\nedited\r\nlast\r\n'
  file('.gitattributes', '*.js text eol=crlf filter=local\r\n*.md text=auto\r\n')
  file('script.js', original)
  file('auto.ts', original)
  file('guide.md', original)
  file('touched.ts', original)
  file('initial.ts', original.replaceAll('\r\n', '\n'))
  utimesSync(join(root, 'initial.ts'), 1, 1)
  utimesSync(join(root, 'touched.ts'), 1, 1)
  git('add', 'initial.ts')
  git('-c', 'core.autocrlf=true', 'add', '.')
  git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'base')
  const paths = ['auto.ts', 'guide.md', 'initial.ts', 'script.js']
  for (const name of paths) {
    expect(git('show', `:${name}`).toString()).toBe('first\nold\nlast\n')
    file(name, edited)
  }
  // Simulate Git dropping cached stat information for a recently edited file.
  git('update-index', '--cacheinfo', `100644,${git('rev-parse', ':auto.ts').toString().trim()},auto.ts`)
  expect(git('-c', 'core.autocrlf=true', 'diff', '--numstat').toString())
    .toBe(paths.map(name => `1\t1\t${name}\n`).join(''))
  utimesSync(join(root, 'touched.ts'), 10, 10)
  git('config', 'core.autocrlf', 'true')
  git('config', 'filter.local.clean', 'echo unexpected > invoked')
  const index = readFileSync(join(root, '.git', 'index'))
  expect(await review()).toMatchObject({
    status: 'ready', skipped: 0,
    changes: paths.map(path => ({
      path, kind: 'unstaged', status: 'M', added: 1, removed: 1,
      diff: '@@ -1,3 +1,3 @@\n first\n-old\n+edited\n last',
    })),
  })
  expect(existsSync(join(root, 'invoked'))).toBe(false)
  expect(readFileSync(join(root, '.git', 'index'))).toEqual(index)
  for (const name of paths) expect(readFileSync(join(root, name), 'utf8')).toBe(edited)
  expect(readFileSync(join(root, 'touched.ts'), 'utf8')).toBe(original)
}, 20000)

it('shows actual line ending changes when conversion is disabled or the checkout used LF', async () => {
  const { git, root, file, review } = await fixture()
  git('init', '-q')
  file('.gitattributes', '*.js -text\n')
  file('raw.js', 'first\nlast\n')
  file('raw.ts', 'first\nlast\n')
  utimesSync(join(root, 'raw.ts'), 1, 1)
  git('add', '.')
  git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'base')
  file('raw.js', 'first\r\nlast\r\n')
  file('raw.ts', 'first\r\nlast\r\n')
  expect(await review()).toMatchObject({
    status: 'ready', skipped: 0,
    changes: ['raw.js', 'raw.ts'].map(path => ({
      path, kind: 'unstaged', added: 2, removed: 2, diff: expect.stringContaining('+first␍'),
    })),
  })
}, 15000)

it('keeps UTF-8 BOM additions and removals visible on both sides of the index', async () => {
  const { git, file, review } = await fixture()
  git('init', '-q')
  file('add.js', 'line\n')
  file('remove.js', '\ufeffline\n')
  git('add', '.')
  git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'base')
  file('add.js', '\ufeffline\n')
  file('remove.js', 'line\n')
  git('add', '.')
  file('add.js', 'line\n')
  file('remove.js', '\ufeffline\n')
  const plus = { added: 1, removed: 1, diff: expect.stringContaining('-line\n+\ufeffline') }
  const minus = { added: 1, removed: 1, diff: expect.stringContaining('-\ufeffline\n+line') }
  expect((await review()).changes).toMatchObject([
    { path: 'add.js', kind: 'staged', ...plus },
    { path: 'remove.js', kind: 'staged', ...minus },
    { path: 'add.js', kind: 'unstaged', ...minus },
    { path: 'remove.js', kind: 'unstaged', ...plus },
  ])
}, 15000)

it('discloses raw counts for ambiguous CRLF conversion with a simultaneous text edit', async () => {
  const { git, root, file, review } = await fixture()
  git('init', '-q')
  git('config', 'core.autocrlf', 'false')
  file('mixed.ts', 'one\ntwo\nthree\n')
  file('explicit.ts', 'one\ntwo\nthree\n')
  file('.gitattributes', 'explicit.ts text\n')
  utimesSync(join(root, 'mixed.ts'), 1, 1)
  git('add', '.')
  git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'base')
  for (const name of ['mixed.ts', 'explicit.ts']) file(name, 'one\r\nchanged\r\nthree\r\n')
  expect(git('diff', '--numstat').toString()).toBe('1\t1\texplicit.ts\n3\t3\tmixed.ts\n')
  const { changes } = await review()
  expect(changes).toMatchObject([
    { path: 'explicit.ts', added: 1, removed: 1 },
    { path: 'mixed.ts', added: 1, removed: 1, eolInferred: true, rawAdded: 3, rawRemoved: 3 },
  ])
  expect(changes[0]).not.toHaveProperty('eolInferred')
}, 15000)

it('handles unborn HEAD and never climbs to a parent repo or follows a gitdir pointer', async () => {
  const { git, file, review, project } = await fixture()
  expect(await review()).toMatchObject({ status: 'none', changes: [] })
  file('.git', 'gitdir: ../outside')
  expect(await review()).toMatchObject({ status: 'unavailable', changes: [] })
  unlinkSync(join(project.directory().root, '.git'))
  git('init', '-q')
  file('new.js', 'line')
  file('empty.js', '')
  git('add', 'new.js', 'empty.js')
  expect((await review()).changes).toMatchObject([
    { path: 'empty.js', kind: 'staged', status: 'A', added: 0, removed: 0 },
    { path: 'new.js', kind: 'staged', status: 'A', added: 1 },
  ])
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
