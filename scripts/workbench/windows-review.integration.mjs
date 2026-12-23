import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { EventEmitter, once } from 'node:events'
import { createInterface } from 'node:readline'
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import authorization from '../../electron/workbench/authorization.cjs'

const windows = process.platform === 'win32' && process.arch === 'x64'
test('AppContainer read review and cancellation', { skip: !windows }, async t => {
  const root = mkdtempSync(join(tmpdir(), 'aittco-review-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }))
  const { SystemRoot, TEMP, TMP, USERPROFILE, LOCALAPPDATA, APPDATA, windir } = process.env
  const compiler = join(SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
  const exe = join(root, 'Review.exe')
  const sources = ['WindowsSnapshot.cs', 'WindowsIsolation.cs'].map(name => fileURLToPath(new URL(name, import.meta.url)))
  execFileSync(compiler, ['/nologo', '/platform:x64', '/main:WindowsIsolation', `/out:${exe}`, ...sources],
    { cwd: root, windowsHide: true, timeout: 30000 })
  const env = { SystemRoot, TEMP, TMP, USERPROFILE, LOCALAPPDATA, APPDATA, windir }
  for (const stage of ['pending', 'locked']) {
    for (const fault of ['disconnect', 'truncated', 'timeout', 'partial', 'invalid', 'crash']) {
      await t.test(`${stage} ${fault}`, async () => {
        const cwd = mkdtempSync(join(root, 'aittco-r2-'))
        const ancestor = join(cwd, 'workspace')
        const file = join(ancestor, 'project', 'sub', 'item.txt')
        const mode = fault === 'crash' ? `crash-${stage}` : 'review-short'
        const host = spawn(exe, [mode], { cwd, env, windowsHide: true, timeout: 20000, stdio: ['pipe', 'pipe', 'inherit'] })
        const done = once(host, 'close')
        const lines = createInterface({ input: host.stdout })[Symbol.asyncIterator]()
        try {
          assert.equal((await lines.next()).value, 'ready')
          if (stage === 'locked') {
            host.stdin.write('check\n')
            assert.equal((await lines.next()).value, 'match')
            assert.throws(() => writeFileSync(file, 'blocked'), { code: /^(EBUSY|EPERM|EACCES)$/ })
            assert.throws(() => renameSync(ancestor, ancestor + '.moved'), { code: /^(EBUSY|EPERM|EACCES)$/ })
          }
          const start = performance.now()
          if (fault === 'disconnect') host.stdin.end()
          if (fault === 'truncated') host.stdin.end(stage === 'pending' ? 'check' : 'stop')
          if (fault === 'partial') host.stdin.write('stop')
          if (fault === 'invalid') host.stdin.write('unexpected\n')
          if (fault === 'crash') host.stdin.write('crash\n')
          const reason = ({ partial: 'timeout', truncated: 'disconnect' })[fault] ?? fault
          assert.equal((await lines.next()).value, `stopped-${reason}`)
          const elapsed = performance.now() - start
          if (reason === 'timeout') assert.ok(elapsed >= 1000)
          assert.ok(elapsed < 6000)
          assert.deepEqual(await done, [0, null])
          writeFileSync(file, 'released')
          renameSync(file, file + '.released')
          renameSync(ancestor, ancestor + '.released')
        } finally {
          if (!host.stdin.writableEnded) host.stdin.end()
          await done
        }
      })
    }
  }
  for (const scenario of ['pending', 'locked', 'account', 'project', 'window', 'accepted', 'rejected', 'replaced', 'edited', 'ancestor', 'junction', 'missing', 'private']) {
    await t.test(scenario, async () => {
      const cwd = mkdtempSync(join(root, 'aittco-r2-'))
      const ancestor = join(cwd, 'workspace')
      const file = join(ancestor, 'project', 'sub', 'item.txt')
      const host = spawn(exe, ['review'], { cwd, env, windowsHide: true, timeout: 20000, stdio: ['pipe', 'pipe', 'inherit'] })
      const done = once(host, 'close')
      const lines = createInterface({ input: host.stdout })[Symbol.asyncIterator]()
      const run = new AbortController()
      const account = new AbortController()
      const project = new AbortController()
      const contents = Object.assign(new EventEmitter(), { id: 1, isDestroyed: () => false })
      let version = 'initial'
      // Synthetic lease and project. Only a locked match can preserve the original review version.
      const auth = authorization.createAuthorization({
        runId: 'run', runSignal: run.signal, accountSignal: account.signal,
        projectSignal: project.signal, contents,
        project: { projectId: 'project', inspect: () => version, revoke: () => { version = null } },
        sandboxLease: { authorize: (_, tool) => tool === 'read', close: () => host.stdin.end('stop\n') },
        getState: () => ({ projectId: 'project', accountId: 'account', modelId: 'offline', mode: 'code', permission: 'ask',
          gates: { workspace: true, account: true, model: true, system: true, budget: true, sandbox: true } }),
      })
      try {
        assert.equal((await lines.next()).value, 'ready')
        if (scenario === 'private') {
          assert.equal(readFileSync(join(ancestor, 'private.txt'), 'utf8'), 'outside')
          assert.equal(readFileSync(join(cwd, 'control', 'boundary'), 'utf8'), 'list-denied,read-denied,write-denied')
        }
        const call = { toolCallId: 'call', tool: 'read', path: 'sub/item.txt' }
        const { approvalId } = auth.check(call)
        assert.ok(approvalId)
        version = null
        const reply = { runId: 'run', approvalId, decision: 'accept' }
        if (scenario !== 'pending') {
          if (scenario === 'ancestor') {
            renameSync(ancestor, ancestor + '.old')
            renameSync(join(cwd, 'alternate'), ancestor)
            renameSync(join(ancestor + '.old', 'project'), join(ancestor, 'project'))
          }
          if (scenario === 'junction' || scenario === 'missing') {
            renameSync(ancestor, ancestor + '.old')
            if (scenario === 'junction') symlinkSync(ancestor + '.old', ancestor, 'junction')
          }
          if (scenario === 'replaced') renameSync(file, file + '.old')
          if (scenario === 'replaced' || scenario === 'edited') writeFileSync(file, 'changed')
          host.stdin.write('check\n')
          const status = (await lines.next()).value
          assert.equal(status, ({ replaced: 'file', edited: 'content', ancestor: 'ancestor', junction: 'ancestor', missing: 'ancestor' })[scenario] ?? 'match')
          if (status === 'ancestor') assert.equal(existsSync(join(cwd, 'request', 'check')), false)
          if (status === 'match') {
            version = 'initial'
            assert.throws(() => writeFileSync(file, 'blocked'), { code: /^(EBUSY|EPERM|EACCES)$/ })
            assert.throws(() => renameSync(ancestor, ancestor + '.moved'), { code: /^(EBUSY|EPERM|EACCES)$/ })
          }
          if (['accepted', 'rejected', 'replaced', 'edited', 'ancestor', 'junction', 'missing', 'private'].includes(scenario)) {
            const decision = scenario === 'rejected' ? 'reject' : 'accept'
            assert.equal(auth.resolve({ ...reply, decision }, call), scenario === 'accepted' || scenario === 'private')
            // Even a later matching snapshot cannot revive a consumed approval.
            version = 'initial'
            assert.equal(auth.resolve(reply, call), false)
          }
        }
        if (scenario === 'account') account.abort()
        else if (scenario === 'project') project.abort()
        else if (scenario === 'window') contents.emit('destroyed')
        else if (scenario === 'locked' || scenario === 'pending') run.abort()
        else auth.revoke() // This diagnostic ends after one decision.
        assert.equal(host.stdin.writableEnded, true)
        assert.equal(auth.resolve(reply, call), false)
        assert.equal((await lines.next()).value, 'stopped')
        assert.deepEqual(await done, [0, null])
        if (scenario === 'junction') unlinkSync(ancestor)
        if (scenario === 'junction' || scenario === 'missing') renameSync(ancestor + '.old', ancestor)
        writeFileSync(file, 'released')
        renameSync(file, file + '.released')
        renameSync(ancestor, ancestor + '.released')
      } finally {
        if (host.exitCode === null && !host.stdin.writableEnded) run.abort()
        await done
      }
    })
  }
})
