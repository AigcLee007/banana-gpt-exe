import { createRequire } from 'node:module'
import { expect, it } from 'vitest'

const { createApprovals } = createRequire(import.meta.url)('../../../electron/workbench/approval.cjs')
const action = {
  runId: 'run', toolCallId: 'call', windowId: 1, accountId: 'user', projectId: 'project',
  mode: 'code', permission: 'default', tool: 'patch', args: '{"file":"a"}', targetVersion: 'v1',
}
const gates = {
  project: true, workspace: true, account: true, model: true,
  system: true, budget: true, sandbox: true,
}

function pending() {
  let now = 0
  const queue = createApprovals(() => now)
  const approvalId = queue.request(action, gates)
  const reply = { approvalId, runId: action.runId, decision: 'accept' }
  return { queue, reply, expire: () => { now = 60_000 } }
}

it('consumes a matching approval once, even across repeated requests', () => {
  const { queue, reply } = pending()
  expect(queue.request(action, gates)).toBeNull()
  expect(queue.resolve(reply, action, gates)).toBe(true)
  expect(queue.resolve(reply, action, gates)).toBe(false)
  expect(queue.request(action, gates)).toBeNull()
  expect(createApprovals().resolve(reply, action, gates)).toBe(false)
})

it.each(Object.keys(action))('invalidates the original approval when %s changes', field => {
  const { queue, reply } = pending()
  expect(queue.resolve(reply, { ...action, [field]: 'changed' }, gates)).toBe(false)
  expect(queue.resolve(reply, action, gates)).toBe(false)
})

it('never approves missing state, reads without review, or denied actions', () => {
  for (const change of [{ targetVersion: '' }, { args: {} }, { tool: 'list' }, { mode: 'plan' }]) {
    expect(createApprovals().request({ ...action, ...change }, gates)).toBeNull()
  }
  const { queue, reply } = pending()
  expect(queue.resolve(reply, action, { ...gates, sandbox: false })).toBe(false)
  expect(queue.resolve(reply, action, gates)).toBe(false)
})

it('rejects declined, malformed, expired, cancelled and wrong-run replies permanently', () => {
  for (const change of [{ decision: 'decline' }, { decision: true }, { runId: 'other' }, {}]) {
    const { queue, reply, expire } = pending()
    if (!Object.keys(change).length) expire()
    expect(queue.resolve({ ...reply, ...change }, action, gates)).toBe(false)
    expect(queue.resolve(reply, action, gates)).toBe(false)
  }
  const { queue, reply } = pending()
  queue.revoke()
  expect(queue.resolve(reply, action, gates)).toBe(false)
  expect(queue.request(action, gates)).toBeNull()
})
