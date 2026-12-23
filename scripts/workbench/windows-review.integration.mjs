import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { EventEmitter, once } from 'node:events'
import { createInterface } from 'node:readline'
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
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
  for (const stage of ['pending', 'locked', 'delivered']) {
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
          if (stage !== 'pending') {
            host.stdin.write('check\n')
            assert.equal((await lines.next()).value, 'match')
            if (stage === 'delivered') {
              host.stdin.write('read\n')
              assert.equal((await lines.next()).value, 'delivered')
              assert.ok(existsSync(join(cwd, 'control', 'received')))
            }
            assert.throws(() => writeFileSync(file, 'blocked'), { code: /^(EBUSY|EPERM|EACCES)$/ })
            assert.throws(() => renameSync(ancestor, ancestor + '.moved'), { code: /^(EBUSY|EPERM|EACCES)$/ })
          }
          const start = performance.now()
          if (fault === 'disconnect') host.stdin.end()
          if (fault === 'truncated') host.stdin.end(({ pending: 'check', locked: 'read', delivered: 'consume' })[stage])
          if (fault === 'partial') host.stdin.write(stage === 'delivered' ? 'consume' : 'stop')
          if (fault === 'invalid') host.stdin.write(({ pending: 'unexpected', locked: 'consume', delivered: 'read' })[stage] + '\n')
          if (fault === 'crash') host.stdin.write('crash\n')
          const reason = ({ partial: 'timeout', truncated: 'disconnect' })[fault] ?? fault
          assert.equal((await lines.next()).value, `stopped-${reason}`)
          const elapsed = performance.now() - start
          if (reason === 'timeout') assert.ok(elapsed >= 1000)
          assert.ok(elapsed < 6000)
          assert.deepEqual(await done, [0, null])
          assert.equal(existsSync(join(cwd, 'request', 'handle')), stage === 'delivered')
          assert.equal(existsSync(join(cwd, 'request', 'consume')), false)
          assert.equal(existsSync(join(cwd, 'control', 'reading')), false)
          assert.equal(existsSync(join(cwd, 'control', 'read-only')), false)
          assert.equal(readFileSync(file, 'utf8'), 'initial')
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
  const revokeAfter = ['delivered-run', 'delivered-account', 'delivered-project', 'delivered-window']
  for (const scenario of [...revokeAfter, 'pending', 'locked', 'account', 'project', 'window', 'accepted', 'rejected', 'replaced', 'edited',
    'ancestor', 'junction', 'missing', 'private', 'singleFile', 'early', 'repeat', 'gone', 'busy', 'retarget']) {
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
      let writer
      let stopped = 'stopped'
      const consume = ['accepted', 'private', 'singleFile', 'repeat'].includes(scenario)
      const permitted = consume || revokeAfter.includes(scenario)
      // Synthetic lease and project. Only a locked match can preserve the original review version.
      const auth = authorization.createAuthorization({
        runId: 'run', runSignal: run.signal, accountSignal: account.signal,
        projectSignal: project.signal, contents,
        project: { projectId: 'project', inspect: () => version, revoke: () => { version = null } },
        sandboxLease: { authorize: (_, tool) => tool === 'read', close: () => { if (!host.stdin.writableEnded) host.stdin.end('stop\n') } },
        getState: () => ({ projectId: 'project', accountId: 'account', modelId: 'offline', mode: 'code', permission: 'ask',
          gates: { workspace: true, account: true, model: true, system: true, budget: true, sandbox: true } }),
      })
      try {
        assert.equal((await lines.next()).value, 'ready')
        if (scenario === 'private' || scenario === 'singleFile') {
          assert.equal(readFileSync(join(ancestor, 'private.txt'), 'utf8'), 'outside')
          assert.equal(readFileSync(join(ancestor, 'project', 'sub', 'neighbor.txt'), 'utf8'), 'neighbor')
          assert.equal(readFileSync(join(ancestor, 'project', '.env'), 'utf8'), 'fixture')
          assert.equal(readFileSync(join(cwd, 'control', 'boundary'), 'utf8'), 'paths-denied')
        }
        const call = { toolCallId: 'call', tool: 'read', path: 'sub/item.txt' }
        const { approvalId } = auth.check(call)
        assert.ok(approvalId)
        version = null
        const reply = { runId: 'run', approvalId, decision: 'accept' }
        if (scenario === 'early') {
          host.stdin.write('read\n')
          stopped = 'stopped-invalid'
        } else if (scenario !== 'pending') {
          if (scenario === 'ancestor') {
            renameSync(ancestor, ancestor + '.old')
            renameSync(join(cwd, 'alternate'), ancestor)
            renameSync(join(ancestor + '.old', 'project'), join(ancestor, 'project'))
          }
          if (scenario === 'junction' || scenario === 'missing') {
            renameSync(ancestor, ancestor + '.old')
            if (scenario === 'junction') symlinkSync(ancestor + '.old', ancestor, 'junction')
          }
          if (scenario === 'busy') writer = openSync(file, 'r+')
          if (scenario === 'replaced' || scenario === 'gone') renameSync(file, file + '.old')
          if (scenario === 'replaced' || scenario === 'edited') writeFileSync(file, 'changed')
          host.stdin.write('check\n')
          const status = (await lines.next()).value
          assert.equal(status, ({ replaced: 'file', edited: 'content', ancestor: 'ancestor', junction: 'ancestor',
            missing: 'ancestor', gone: 'unavailable', busy: 'unavailable' })[scenario] ?? 'match')
          if (writer !== undefined) { closeSync(writer); writer = undefined }
          if (scenario === 'gone') renameSync(file + '.old', file)
          assert.equal(existsSync(join(cwd, 'request', 'handle')), false)
          if (status === 'match') {
            version = 'initial'
            assert.throws(() => writeFileSync(file, 'blocked'), { code: /^(EBUSY|EPERM|EACCES)$/ })
            assert.throws(() => renameSync(ancestor, ancestor + '.moved'), { code: /^(EBUSY|EPERM|EACCES)$/ })
          }
          if (!['locked', 'account', 'project', 'window'].includes(scenario)) {
            const decision = scenario === 'rejected' ? 'reject' : 'accept'
            const target = scenario === 'retarget' ? { ...call, path: 'sub/neighbor.txt' } : call
            const accepted = auth.resolve({ ...reply, decision }, target)
            assert.equal(accepted, permitted)
            if (accepted) {
              host.stdin.write('read\n')
              assert.equal((await lines.next()).value, 'delivered')
              assert.ok(existsSync(join(cwd, 'control', 'received')))
              assert.equal(existsSync(join(cwd, 'control', 'reading')), false)
              if (consume) {
                host.stdin.write('consume\n')
                assert.equal((await lines.next()).value, 'read-only')
              }
              assert.equal(readFileSync(file, 'utf8'), 'initial')
              if (scenario === 'repeat') {
                host.stdin.write('read\n')
                stopped = 'stopped-invalid'
              }
            }
            // Even a later matching snapshot cannot revive a consumed approval.
            version = 'initial'
            assert.equal(auth.resolve(reply, call), false)
          }
        }
        if (stopped === 'stopped-invalid') {
          host.stdin.end()
          auth.revoke()
        } else if (scenario === 'account' || scenario === 'delivered-account') account.abort()
        else if (scenario === 'project' || scenario === 'delivered-project') project.abort()
        else if (scenario === 'window' || scenario === 'delivered-window') contents.emit('destroyed')
        else if (['locked', 'pending', 'delivered-run'].includes(scenario)) run.abort()
        else auth.revoke() // This diagnostic ends after one decision.
        assert.equal(host.stdin.writableEnded, true)
        assert.equal(auth.resolve(reply, call), false)
        assert.equal((await lines.next()).value, stopped)
        assert.deepEqual(await done, [0, null])
        assert.equal(existsSync(join(cwd, 'request', 'handle')), permitted)
        assert.equal(existsSync(join(cwd, 'request', 'consume')), consume)
        assert.equal(existsSync(join(cwd, 'control', 'reading')), consume)
        assert.equal(existsSync(join(cwd, 'control', 'read-only')), consume)
        if (scenario === 'junction') unlinkSync(ancestor)
        if (scenario === 'junction' || scenario === 'missing') renameSync(ancestor + '.old', ancestor)
        writeFileSync(file, 'released')
        renameSync(file, file + '.released')
        renameSync(ancestor, ancestor + '.released')
      } finally {
        if (writer !== undefined) closeSync(writer)
        if (host.exitCode === null && !host.stdin.writableEnded) run.abort()
        await done
      }
    })
  }
})
