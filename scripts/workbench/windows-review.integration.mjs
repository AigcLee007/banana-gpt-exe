import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { EventEmitter, once } from 'node:events'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import authorization from '../../electron/workbench/authorization.cjs'
import sandbox from '../../electron/workbench/sandbox.cjs'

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
              host.stdin.write('read 10000\n')
              assert.equal((await lines.next()).value, 'delivered')
              assert.ok(existsSync(join(cwd, 'control', 'received')))
            }
            assert.throws(() => writeFileSync(file, 'blocked'), { code: /^(EBUSY|EPERM|EACCES)$/ })
            assert.throws(() => renameSync(ancestor, ancestor + '.moved'), { code: /^(EBUSY|EPERM|EACCES)$/ })
          }
          const start = performance.now()
          if (fault === 'disconnect') host.stdin.end()
          if (fault === 'truncated') host.stdin.end(({ pending: 'check', locked: 'read 1000', delivered: 'consume' })[stage])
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
  const denyBefore = ['expired', 'elapsed', 'lease-closed', 'run-stopped', 'job-lost', 'network-unknown', 'expired-in-inspect']
  const invalidFrames = new Map([
    ['unbounded', 'read'], ['zero', 'read 0'], ['negative', 'read -1'], ['extended', 'read 10001'],
    ['overflow', 'read 4294967296'], ['leading-zero', 'read 010'], ['suffix', 'read 50x'],
  ])
  const fragments = ['split-run', 'split-account', 'split-project', 'split-window', 'split-navigation',
    'split-renderer', 'split-disconnect', 'split-accepted']
  for (const scenario of [...fragments, 'in-transit', ...invalidFrames.keys(), ...denyBefore, 'expired-in-review', ...revokeAfter, 'pending', 'locked', 'account', 'project', 'window', 'accepted', 'rejected', 'replaced', 'edited',
    'ancestor', 'junction', 'missing', 'private', 'singleFile', 'early', 'repeat', 'gone', 'busy', 'retarget']) {
    await t.test(scenario, async () => {
      const cwd = mkdtempSync(join(root, 'aittco-r2-'))
      const ancestor = join(cwd, 'workspace')
      const file = join(ancestor, 'project', 'sub', 'item.txt')
      const split = fragments.includes(scenario)
      const host = spawn(exe, [split ? 'review-split' : 'review'], { cwd, env, windowsHide: true, timeout: 20000, stdio: ['pipe', 'pipe', 'inherit'] })
      const done = once(host, 'close')
      const lines = createInterface({ input: host.stdout })[Symbol.asyncIterator]()
      const run = new AbortController()
      const account = new AbortController()
      const project = new AbortController()
      const contents = Object.assign(new EventEmitter(), { id: 1, isDestroyed: () => false })
      let version = 'initial'
      let writer
      let partialRead = false
      function beginRead(prefix) {
        partialRead = true
        host.stdin.write(prefix)
      }
      function finishRead(rest) {
        if (!partialRead || host.stdin.writableEnded) return false
        host.stdin.write(rest + '\n')
        partialRead = false
        return true
      }
      let stopped = 'stopped'
      const consume = ['accepted', 'private', 'singleFile', 'repeat', 'split-accepted'].includes(scenario)
      const permitted = consume || revokeAfter.includes(scenario)
      const approved = split || permitted || scenario === 'in-transit' || invalidFrames.has(scenario)
      // Offline capabilities only. Never derive network isolation from a loopback timeout.
      const scope = { runId: 'run', projectId: 'project', accountId: 'account' }
      const capabilities = { restrictedToken: true, jobObject: true, filesystemBoundary: true, networkDenied: true }
      let wall = 1000
      let ticks = 0
      let expireInInspect = false
      const lease = sandbox.createSandbox({
        now: () => wall, monotonic: () => ticks,
        probe: binding => ({ ...binding, ...capabilities, expiresAt: 3000 }),
      }).acquire(scope)
      assert.ok(lease)
      const auth = authorization.createAuthorization({
        runId: 'run', runSignal: run.signal, accountSignal: account.signal,
        projectSignal: project.signal, contents,
        project: {
          projectId: scope.projectId,
          inspect: () => {
            if (expireInInspect) ticks = 2000
            return version
          },
          revoke: () => { version = null },
        },
        sandboxLease: {
          authorize: lease.authorize,
          close() {
            lease.close()
            // EOF discards an incomplete frame. Never append a command to its bytes.
            if (!host.stdin.writableEnded) host.stdin.end(partialRead ? undefined : 'stop\n')
          },
        },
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
          host.stdin.write('read 1000\n')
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
            if (scenario === 'expired-in-review') wall = 3000
            const take = auth.prepareRead({ ...reply, decision }, target)
            assert.equal(typeof take === 'function', approved || denyBefore.includes(scenario))
            if (scenario === 'in-transit') ticks = 1900
            if (scenario === 'expired') wall = 3000
            if (scenario === 'elapsed') ticks = 2000
            if (scenario === 'lease-closed') lease.close()
            if (scenario === 'run-stopped') run.abort()
            if (scenario === 'job-lost') capabilities.jobObject = false
            if (scenario === 'network-unknown') capabilities.networkDenied = false
            if (scenario === 'expired-in-inspect') expireInInspect = true
            const accepted = take?.() ?? false
            assert.equal(accepted, approved)
            if (denyBefore.includes(scenario) || scenario === 'expired-in-review') {
              assert.equal(host.stdin.writableEnded, true)
              assert.equal(lease.authorize(scope, 'read'), false)
            }
            if (accepted) {
              const budget = lease.readBudgetMs(scope)
              assert.equal(budget, scenario === 'in-transit' ? 100 : 2000)
              const frame = invalidFrames.get(scenario) ?? `read ${budget}`
              if (split) {
                // The prefix alone is a valid budget if accidentally terminated.
                beginRead(frame.slice(0, 8))
                assert.equal((await lines.next()).value, 'partial')
                assert.equal(existsSync(join(cwd, 'request', 'handle')), false)
                assert.throws(() => writeFileSync(file, 'blocked'), { code: /^(EBUSY|EPERM|EACCES)$/ })
                if (!permitted) {
                  if (scenario === 'split-run') run.abort()
                  if (scenario === 'split-account') account.abort()
                  if (scenario === 'split-project') project.abort()
                  if (scenario === 'split-window') contents.emit('destroyed')
                  if (scenario === 'split-navigation') contents.emit('did-start-navigation', { isMainFrame: true })
                  if (scenario === 'split-renderer') contents.emit('render-process-gone')
                  if (scenario === 'split-disconnect') host.stdin.end()
                  assert.equal(host.stdin.writableEnded, true)
                  if (scenario !== 'split-disconnect') {
                    assert.equal(lease.readBudgetMs(scope), 0)
                    assert.equal(version, null)
                  }
                  stopped = 'stopped-disconnect'
                }
                // Simulate a queued continuation running after cancellation.
                assert.equal(finishRead(frame.slice(8)), permitted)
              } else {
                beginRead(frame)
                if (scenario === 'in-transit') await delay(200)
                assert.ok(finishRead(''))
                if (!permitted) stopped = scenario === 'in-transit' ? 'stopped-expired' : 'stopped-invalid'
              }
            }
            if (permitted) {
              assert.equal((await lines.next()).value, 'delivered')
              assert.ok(existsSync(join(cwd, 'control', 'received')))
              assert.equal(existsSync(join(cwd, 'control', 'reading')), false)
              if (consume) {
                host.stdin.write('consume\n')
                assert.equal((await lines.next()).value, 'read-only')
              }
              assert.equal(readFileSync(file, 'utf8'), 'initial')
              if (scenario === 'repeat') {
                host.stdin.write('read 2000\n')
                stopped = 'stopped-invalid'
              }
            }
            if (take) assert.equal(take(), false)
            // Even a later matching snapshot cannot revive a consumed approval.
            version = 'initial'
            assert.equal(auth.resolve(reply, call), false)
          }
        }
        if (stopped !== 'stopped') {
          if (!host.stdin.writableEnded) host.stdin.end()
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
        if (split) assert.equal(readFileSync(file, 'utf8'), 'initial')
        assert.equal(existsSync(join(cwd, 'request', 'handle.tmp')), false)
        assert.equal(existsSync(join(cwd, 'request', 'handle')), permitted)
        assert.equal(existsSync(join(cwd, 'control', 'received')), permitted)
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
