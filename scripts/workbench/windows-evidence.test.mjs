import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarizeWindows } from './windows-evidence.mjs'
import sandbox from '../../electron/workbench/sandbox.cjs'

const sample = {
  baseline: true, appContainer: true, projectReadWrite: true, siblingReadDenied: true,
  siblingWriteDenied: true, childInJob: true, childSiblingDenied: true, treeStopped: true,
}
for (const loopback of ['timeout', 'denied', 'connected']) {
  test(`${loopback} never proves network isolation or authorizes execution`, () => {
    const source = { ...sample, loopback }
    const result = summarizeWindows(source)
    source.loopback = 'invalid'
    assert.deepEqual(result, { platform: 'win32', arch: 'x64', siblingBoundary: 'observed',
      jobCleanup: 'observed', ipv4Loopback: loopback, networkIsolation: loopback === 'connected' ? 'failed' : 'unverified' })
    assert.ok(Object.isFrozen(result))
    const scope = { runId: 'run', projectId: 'project', accountId: 'account' }
    assert.equal(sandbox.createSandbox({ platform: 'win32', probe: () => result }).acquire(scope), null)
  })
}
test('rejects missing controls, partial evidence, unexpected fields and accessors', () => {
  const valid = { ...sample, loopback: 'timeout' }
  for (const key of Object.keys(sample)) {
    for (const bad of [false, 'true', null]) assert.throws(() => summarizeWindows({ ...valid, [key]: bad }), /invalid evidence/)
  }
  for (const bad of [null, [], sample, { ...valid, path: 'private' }, { ...valid, loopback: 'unknown' },
    { ...valid, get baseline() { throw Error('unexpected getter') } }]) {
    assert.throws(() => summarizeWindows(bad), /invalid evidence/)
  }
})
