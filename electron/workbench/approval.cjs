const { randomUUID } = require('node:crypto')
const { evaluate } = require('./policy.cjs')

const fields = ['runId', 'toolCallId', 'accountId', 'projectId', 'mode', 'permission', 'tool', 'args', 'targetVersion']
const lifetime = 60_000

// One instance per run. Keep only primitive snapshots supplied by the main process.
// args is the complete serialized action, including any destinations and costs.
function createApprovals(now = Date.now) {
  const pending = new Map()
  const seen = new Set()
  let revoked = false

  function request(action, gates) {
    if (revoked || !action || !Number.isSafeInteger(action.windowId) || action.windowId <= 0) return null
    if (!fields.every(key => typeof action[key] === 'string' && action[key].length)) return null
    if (evaluate(action, gates) !== 'ask' || seen.has(action.toolCallId)) return null
    const id = randomUUID()
    seen.add(action.toolCallId)
    const snapshot = Object.fromEntries(fields.map(key => [key, action[key]]))
    pending.set(id, { snapshot, windowId: action.windowId, issued: now(), start: performance.now() })
    return id
  }

  // Only reply comes from the renderer. Rebuild the action and gates before dispatch.
  function resolve(reply, current, gates) {
    return consume(reply?.approvalId, reply?.runId, reply?.decision === 'accept', current, gates)
  }

  // This entry point is private to the main process. It consumes the same
  // single-use snapshot without inventing a user decision or exposing IPC.
  function authorizePolicy(id, current, gates) {
    return consume(id, current.runId, ['patch', 'shell'].includes(current.tool), current, gates)
  }

  function consume(id, runId, approved, current, gates) {
    const entry = pending.get(id)
    if (!entry) return false
    pending.delete(id)
    const age = now() - entry.issued
    return approved && entry.snapshot.runId === runId &&
      age >= 0 && age < lifetime && performance.now() - entry.start < lifetime &&
      current?.windowId === entry.windowId &&
      fields.every(key => entry.snapshot[key] === current[key]) &&
      evaluate(current, gates) === 'ask'
  }

  function revoke() {
    revoked = true
    pending.clear()
    seen.clear()
  }

  return { request, resolve, revoke, authorizePolicy }
}

module.exports = { createApprovals }
