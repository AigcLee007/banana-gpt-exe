import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { closeSync, linkSync, mkdirSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

test('Windows x64 handle snapshots in a disposable project', {
  skip: process.platform !== 'win32' || process.arch !== 'x64',
}, async t => {
  const root = mkdtempSync(join(tmpdir(), 'aittco-handles-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }))
  const compiler = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
  const exe = join(root, 'Snapshot.exe')
  const source = fileURLToPath(new URL('WindowsSnapshot.cs', import.meta.url))
  execFileSync(compiler, ['/nologo', '/platform:x64', `/out:${exe}`, source], { cwd: root, windowsHide: true, timeout: 30000 })
  for (const [scenario, expected] of Object.entries({ unchanged: 'match', replacement: 'file',
    ancestor: 'ancestor', ancestorJunction: 'reparse', fileSymlink: 'reparse', dirSymlink: 'reparse',
    concurrentRename: 'match', concurrentReplacement: 'project',
    parent: 'parent', project: 'project', edit: 'content', junction: 'reparse', rootJunction: 'reparse', hardlink: 'links',
    writer: 'unavailable', missing: 'unavailable', oversized: 'size', directory: 'type' })) {
    await t.test(scenario, async subtest => {
      const cwd = mkdtempSync(join(root, 'case-'))
      const ancestor = join(cwd, 'workspace')
      const project = join(ancestor, 'project')
      const parent = join(project, 'sub')
      const file = join(parent, 'item.txt')
      const sibling = join(cwd, 'sibling')
      const sentinel = join(sibling, 'item.txt')
      mkdirSync(parent, { recursive: true })
      mkdirSync(sibling)
      writeFileSync(file, 'initial')
      writeFileSync(sentinel, 'private')
      const staged = join(cwd, 'staged')
      if (scenario === 'fileSymlink' || scenario === 'dirSymlink') {
        const directory = scenario === 'dirSymlink'
        try {
          symlinkSync(directory ? sibling : sentinel, staged, directory ? 'dir' : 'file')
        } catch (error) {
          if (error.code !== 'EPERM') throw error
          return subtest.skip('Windows denied symbolic link creation')
        }
      }
      const { SystemRoot, windir, TEMP, TMP } = process.env
      const child = spawn(exe, [], { cwd, env: { SystemRoot, windir, TEMP, TMP },
        windowsHide: true, timeout: 10000, stdio: ['pipe', 'pipe', 'inherit'] })
      const done = once(child, 'close')
      const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
      let writer
      let replacementBlocked = false
      try {
        assert.equal((await lines.next()).value, 'ready')
        if (scenario === 'ancestor') {
          renameSync(ancestor, ancestor + '.old')
          mkdirSync(ancestor)
          renameSync(join(ancestor + '.old', 'project'), project)
        } else if (scenario === 'ancestorJunction') {
          renameSync(ancestor, ancestor + '.old')
          symlinkSync(ancestor + '.old', ancestor, 'junction')
        } else if (scenario === 'fileSymlink' || scenario === 'dirSymlink') {
          const target = scenario === 'dirSymlink' ? parent : file
          renameSync(target, target + '.old')
          renameSync(staged, target)
        } else if (scenario === 'replacement') {
          renameSync(file, file + '.old')
          writeFileSync(file, 'initial')
        } else if (scenario === 'parent' || scenario === 'project') {
          const dir = scenario === 'parent' ? parent : project
          renameSync(dir, dir + '.old')
          mkdirSync(dir)
          const name = scenario === 'parent' ? 'item.txt' : 'sub'
          renameSync(join(dir + '.old', name), join(dir, name))
        } else if (scenario === 'edit') {
          const before = statSync(file)
          writeFileSync(file, 'changed')
          utimesSync(file, before.atime, before.mtime)
        } else if (scenario === 'junction' || scenario === 'rootJunction') {
          const dir = scenario === 'junction' ? parent : project
          renameSync(dir, dir + '.old')
          symlinkSync(sibling, dir, 'junction')
        } else if (scenario === 'hardlink') linkSync(file, join(sibling, 'alias'))
        else if (scenario === 'writer') writer = openSync(file, 'r+')
        else if (scenario === 'oversized') writeFileSync(file, Buffer.alloc(65537))
        else if (scenario === 'missing' || scenario === 'directory') {
          renameSync(file, file + '.old')
          if (scenario === 'directory') mkdirSync(file)
        }
        if (scenario.startsWith('concurrent')) {
          child.stdin.write('pause\n')
          assert.equal((await lines.next()).value, 'ancestor-held')
          assert.throws(() => renameSync(ancestor, ancestor + '.moved'), { code: /^(EBUSY|EPERM|EACCES)$/ })
          if (scenario === 'concurrentReplacement') {
            try { renameSync(project, project + '.old') } catch (error) {
              assert.match(error.code, /^(EBUSY|EPERM|EACCES)$/)
              replacementBlocked = true
              subtest.diagnostic('Windows blocked the child directory rename before replacement')
            }
            if (!replacementBlocked) {
              mkdirSync(project)
              renameSync(join(project + '.old', 'sub'), parent)
            }
          }
        }
        child.stdin.write('check\n')
        assert.equal((await lines.next()).value, replacementBlocked ? 'match' : expected)
        if (scenario === 'unchanged') {
          for (const target of [ancestor, project, parent, file])
            assert.throws(() => renameSync(target, target + '.moved'), { code: /^(EBUSY|EPERM|EACCES)$/ })
          assert.throws(() => writeFileSync(file, 'changed'), { code: /^(EBUSY|EPERM|EACCES)$/ })
        }
        child.stdin.end('release\n')
        assert.deepEqual(await done, [0, null])
        if (scenario === 'unchanged') {
          assert.equal(readFileSync(file, 'utf8'), 'initial')
          writeFileSync(file, 'changed')
          for (const target of [file, parent, project, ancestor]) renameSync(target, target + '.moved')
        }
        if (replacementBlocked) renameSync(project, project + '.old')
        if (scenario.startsWith('concurrent')) renameSync(ancestor, ancestor + '.moved')
        assert.equal(readFileSync(sentinel, 'utf8'), 'private')
      } finally {
        if (writer !== undefined) closeSync(writer)
        if (child.exitCode === null) child.kill()
        await done
      }
    })
  }
})
