import { createRequire } from 'node:module'
import { existsSync, linkSync, mkdirSync, readFileSync,
  renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { projectFixture } from './projectFixture'

const load = createRequire(import.meta.url)
const { chooseProject } = load('../../../electron/workbench/projects.cjs')
const { projectFiles } = load('../../../electron/workbench/tools/files.cjs')
const win = process.platform === 'win32' && process.arch === 'x64'

async function fixture() {
  const base = projectFixture('files-test-')
  onTestFinished(() => rmSync(base, { recursive: true, force: true }))
  const root = join(base, '中文项目')
  const outside = join(base, 'private')
  mkdirSync(join(root, 'src'), { recursive: true })
  mkdirSync(outside)
  writeFileSync(join(root, 'src', 'a.js'), '\ufeff// 人工\r\nreturn 1\r\n')
  writeFileSync(join(outside, 'sibling.txt'), 'private')
  const project = await chooseProject({ showOpenDialog: async () => ({ canceled: false, filePaths: [root] }) }, outside)
  return { root, outside, project, files: projectFiles(project) }
}

it('lists, searches and pages real project text without leaking absolute paths or private files', async () => {
  const { root, outside, project, files } = await fixture()
  for (const name of ['.env.test', '.npmrc', 'signing.key', 'credentials.json']) writeFileSync(join(root, name), 'private')
  writeFileSync(join(root, 'binary.dat'), Buffer.from([0xc3, 0]))
  writeFileSync(join(root, 'settings.ts'), 'const apiKey = "personal-value"')
  writeFileSync(join(root, 'huge.md'), Buffer.alloc(1024 * 1024))
  symlinkSync(outside, join(root, 'alias'), 'junction')
  linkSync(join(outside, 'sibling.txt'), join(root, 'copy'))
  const page = await files.list('', 0)
  expect(JSON.stringify(page)).not.toContain(root)
  expect(page.entries.map((e: {path:string}) => e.path)).toContain('src/a.js')
  expect(JSON.stringify(page)).not.toMatch(/\.env|\.npmrc|\.key|credentials|alias|copy/)
  expect(await files.search('人工')).toMatchObject({ matches: [{ path: 'src/a.js', line: 1 }] })
  expect((await files.read('src/a.js', 0)).text).toBe('// 人工\r\nreturn 1\r\n')
  for (const path of ['../private/sibling.txt', 'C:a', '/root', 'a\\b', 'a/./b', '.git/index', '.env.test',
    'x:y', 'NUL.txt', 'alias/sibling.txt', 'copy', 'binary.dat', 'huge.md', 'settings.ts', 'a?.js']) {
    await expect(files.read(path, 0), path).rejects.toThrow()
  }
  const snap = await files.snapshot()
  expect(snap.files.map((f:{path:string}) => f.path)).toEqual(['src/a.js'])
  project.revoke()
  await expect(files.read('src/a.js', 0)).rejects.toThrow()
}, 20000)

it('preserves exact mixed-EOL matches, rejects ambiguous normalized text and non-roundtrippable changes', async () => {
  const { root, project, files } = await fixture()
  const path = 'mixed.js'
  writeFileSync(join(root, path), 'x\nA\r\nx\r\n')
  const { version } = await files.read(path)
  expect((await files.propose({ path, version, find: 'x\n', replace: 'Y\n' })).after).toBe('Y\nA\r\nx\r\n')
  await expect(files.propose({ path, version, find: 'x\r', replace: 'Y' })).rejects.toThrow()
  await expect(files.propose({ path, version, find: 'x\nA', replace: '\ufeffZ' })).rejects.toThrow()
  const add = { path: 'example.js', version: 'new', find: '', replace: 'ok' }
  await expect(files.propose({ ...add, replace: '\ufeffZ' })).rejects.toThrow()
  await expect(projectFiles(project, 'example').propose(add)).rejects.toThrow()
  expect(existsSync(join(root, add.path))).toBe(false)
})

it('shows the project entry points before generated trees and keeps folder paging stable', async () => {
  const { root, files } = await fixture()
  mkdirSync(join(root, 'build'))
  mkdirSync(join(root, 'electron'))
  writeFileSync(join(root, 'README.md'), '说明')
  writeFileSync(join(root, 'package.json'), '{}')
  writeFileSync(join(root, 'electron', 'main.cjs'), 'entry')
  for (let i = 0; i < 85; i++) writeFileSync(join(root, 'build', `a${i}.txt`), '人工')
  const first = await files.list('')
  const paths = (page: { entries: {path:string}[] }) => page.entries.map(row => row.path)
  expect(paths(first).slice(0, 5).sort()).toEqual(['README.md', 'build', 'electron', 'package.json', 'src'])
  expect(paths(first)).toEqual(expect.arrayContaining(['src/a.js', 'electron/main.cjs']))
  expect((await files.search('人工')).matches[0].path).toBe('src/a.js')
  const second = await files.list('', first.next)
  expect(first.next).toBe(60)
  expect(second.next).toBeNull()
  expect(new Set([...paths(first), ...paths(second)]).size).toBe(92)
  expect(paths(await files.list('build'))).toHaveLength(60)
})

it('excludes private settings and explicitly ignored local outputs without hiding source folders of the same name', async () => {
  const { root, project } = await fixture()
  for (const dir of ['output', 'release', 'src/output']) {
    mkdirSync(join(root, dir))
    writeFileSync(join(root, dir, 'index.ts'), 'generated content')
  }
  writeFileSync(join(root, 'dev-proxy.config.json'), 'private config')
  writeFileSync(join(root, '.gitignore'), '/output/\nrelease/\nlocal.json\n')
  writeFileSync(join(root, 'local.json'), 'personal settings')
  const files = projectFiles(project)
  expect(JSON.stringify(await files.list(''))).not.toMatch(/"output|release|dev-proxy|local\.json/)
  expect((await files.search('generated')).matches).toMatchObject([{ path: 'src/output/index.ts' }])
  for (const file of ['dev-proxy.config.json', '.gitignore', 'local.json', 'output/index.ts', 'release/index.ts'])
    await expect(files.read(file)).rejects.toThrow('CODE_FILE_UNAVAILABLE')
  await expect(files.list('output')).rejects.toThrow()
  expect((await files.snapshot()).files.map((file: {path:string}) => file.path)).toEqual(['src/a.js', 'src/output/index.ts'])
})

it('respects page boundaries for supplementary characters and rejects invalid offsets', async () => {
  const { root, files } = await fixture()
  for (let i = 0; i < 61; i++) writeFileSync(join(root, `src/f${i}.ts`), '')
  const page = await files.list('src', 0)
  expect(page.next).toBe(60)
  expect((await files.list('src', page.next)).entries).toHaveLength(2)
  writeFileSync(join(root, 'long.txt'), 'a'.repeat(7999) + '🐈x')
  expect((await files.read('long.txt')).next).toBe(7999)
  expect((await files.read('long.txt', 7999)).text).toBe('🐈x')
  await expect(files.read('long.txt', 8000)).rejects.toThrow()
  for (const offset of [-1, 0.1, NaN, '0', 2 ** 53]) {
    await expect(files.read('long.txt', offset)).rejects.toThrow()
    await expect(files.list('', offset)).rejects.toThrow()
  }
})

it('locates literal matches across pages, mixed line endings and surrogate pairs with a stable file version', async () => {
  const { root, files } = await fixture()
  const path = 'example.txt'
  const query = 'SUM(2,3)'
  const text = 'a'.repeat(7999) + '🐈\r\nİ xx\rsum(2,3)\n' + 'b'.repeat(7977) + query
  writeFileSync(join(root, path), '\ufeff' + text)
  const { matches } = await files.search(query)
  const { version } = await files.read(path)
  expect(matches).toHaveLength(2)
  expect(matches[0]).toMatchObject({ path, version, line: 3, offsets: [0, 7999], position: text.indexOf('sum(') })
  expect(matches[1]).toMatchObject({ path, version, line: 4, position: text.lastIndexOf(query) })
  for (const hit of matches) {
    const offset = hit.offsets.at(-1)
    const page = await files.read(path, offset)
    expect(page.text.slice(hit.position - offset, hit.position - offset + hit.length).toUpperCase()).toBe(query)
  }
  writeFileSync(join(root, path), text + 'changed')
  expect((await files.read(path)).version).not.toBe(matches[0].version)
})

it.runIf(win)('preserves BOM, CRLF and unrelated local edits, creates new files only when absent', async () => {
  const { root, files } = await fixture()
  const path = 'src/a.js'
  const before = await files.read(path, 0)
  const proposal = await files.propose({ path, version: before.version, find: 'return 1', replace: 'return 2\n// 修复' })
  expect(proposal.before).toBe(before.text)
  expect(readFileSync(join(root, path), 'utf8')).toContain('return 1')
  const afterVersion = await files.apply(proposal)
  expect(readFileSync(join(root, path), 'utf8')).toBe('\ufeff// 人工\r\nreturn 2\r\n// 修复\r\n')
  expect((await files.read(path, 0)).version).toBe(afterVersion)
  await expect(files.apply(proposal)).rejects.toThrow()
  await files.restore({ ...proposal, afterVersion })
  expect(readFileSync(join(root, path), 'utf8')).toBe('\ufeff' + before.text)
  const create = await files.propose({ path: 'src/new.js', version: 'new', find: '', replace: 'export {}' })
  const added = await files.apply(create)
  await expect(files.apply(create)).rejects.toThrow()
  await files.restore({ ...create, afterVersion: added })
  expect(existsSync(join(root, create.path))).toBe(false)
}, 20000)

it.runIf(win)('keeps the main loop responsive and revalidates the file after preparing a transaction', async () => {
  const { root, files } = await fixture()
  const path = 'src/a.js'
  const file = join(root, path)
  const { version } = await files.read(path)
  const change = await files.propose({ path, version, find: 'return 1', replace: 'return 2' })
  const pending = files.apply(change)
  await new Promise<void>(resolve => setImmediate(resolve))
  const contentsDuringPreparation = readFileSync(file, 'utf8')
  writeFileSync(file, '用户在准备期间另存')
  await expect(pending).rejects.toMatchObject({ message: 'CODE_WRITE_CONFLICT', beforeWrite: true })
  expect(contentsDuringPreparation).toContain('return 1')
  expect(readFileSync(file, 'utf8')).toBe('用户在准备期间另存')
}, 20000)

it.runIf(win)('rechecks directory access after preparation for both creation and restoration', async () => {
  const { root, project, files } = await fixture()
  const path = 'new.js'
  const change = await files.propose({ path, version: 'new', find: '', replace: 'new text' })
  let allowed = true
  const pending = files.apply(change, () => { if (!allowed) throw Error('STALE_PROFILE') })
  await new Promise<void>(resolve => setImmediate(resolve))
  allowed = false
  await expect(pending).rejects.toMatchObject({ message: 'STALE_PROFILE', beforeWrite: true })
  expect(existsSync(join(root, path))).toBe(false)
  const afterVersion = await files.apply(change)
  const restoring = files.restore({ ...change, afterVersion })
  await new Promise<void>(resolve => setImmediate(resolve))
  project.revoke()
  await expect(restoring).rejects.toMatchObject({ beforeWrite: true })
  expect(readFileSync(join(root, path), 'utf8')).toBe('new text')
}, 30000)

it.runIf(win)('blocks stale writes, swapped directories, changed identity and manual additions on undo', async () => {
  const { root, files, outside } = await fixture()
  const path = 'src/a.js'
  async function proposed() {
    const { version } = await files.read(path, 0)
    return files.propose({ path, version, find: 'return 1', replace: 'return 2' })
  }
  const old = await proposed()
  writeFileSync(join(root, path), 'return 1 // user')
  await expect(files.apply(old)).rejects.toThrow()
  const current = await proposed()
  const afterVersion = await files.apply(current)
  const point = { ...current, afterVersion }
  writeFileSync(join(root, path), current.after + ' manual')
  await expect(files.restore(point)).rejects.toThrow()
  renameSync(join(root, path), join(root, 'old.js'))
  writeFileSync(join(root, path), current.after)
  await expect(files.restore(point)).rejects.toThrow()
  renameSync(join(root, 'src'), join(root, 'original'))
  symlinkSync(outside, join(root, 'src'), 'junction')
  await expect(files.apply(old)).rejects.toThrow()
  await expect(files.propose({ path: 'src/b.js', version: 'new', find: '', replace: 'oops' })).rejects.toThrow()
  expect(existsSync(join(outside, 'b.js'))).toBe(false)
}, 20000)

it('offers bounded exact search context for edits only and still rejects a stale version', async () => {
  const { root, files } = await fixture()
  const path = 'src/a.js'
  const text = '🐈'.repeat(450) + 'target\r\n' + '🐈'.repeat(450)
  writeFileSync(join(root, path), text)
  expect((await files.search('target')).matches[0].context).toBeUndefined()
  const [hit] = (await files.search('target', undefined, true)).matches
  expect(hit.context).toContain('target\r\n')
  expect(text).toContain(hit.context)
  expect(hit.context.length).toBeLessThan(1000)
  if (!files.writable) return
  const change = { path, version: hit.version, find: hit.context, replace: 'done' }
  expect((await files.propose(change)).after).toContain('done')
  writeFileSync(join(root, path), text + 'changed')
  await expect(files.propose(change)).rejects.toThrow('CODE_WRITE_CONFLICT')
})

it('only reports an absent project README after guarded metadata checks', async () => {
  const { root, files, project, outside } = await fixture()
  expect(files.missingReadme()).toBe(true)
  writeFileSync(join(root, '.gitignore'), 'README.md\n')
  expect(projectFiles(project).missingReadme()).toBe(false)
  const path = join(root, 'README.md')
  writeFileSync(path, 'existing')
  expect(files.missingReadme()).toBe(false)
  renameSync(path, join(root, 'original.md'))
  linkSync(join(outside, 'sibling.txt'), path)
  expect(files.missingReadme()).toBe(false)
})
