const { createApprovals } = require('./approval.cjs')
const { evaluate } = require('./policy.cjs')

const identity = ['projectId', 'accountId', 'modelId', 'mode', 'permission']
const nonempty = value => typeof value === 'string' && value.length > 0

function validCall(call) {
  if (!call || !nonempty(call.toolCallId) || !nonempty(call.path)) return false
  const fields = ['toolCallId', 'path', 'tool']
  if (call.tool === 'patch' && nonempty(call.patch)) fields.push('patch')
  else if (call.tool !== 'read') return false
  return fields.every(key => Object.hasOwn(call, key)) && Object.keys(call).length === fields.length
}

// Offline preflight only. The main process supplies a dedicated project scope and
// fresh signals for each lifetime. No caller-provided path is opened here.
function createAuthorization({
  runId, contents, project, getState, runSignal, accountSignal, projectSignal, sandboxLease,
}) {
  const signals = [runSignal, accountSignal, projectSignal]
  const windowId = contents.id
  const initial = getState()
  if (!nonempty(runId) || !Number.isSafeInteger(windowId) || windowId <= 0 ||
      contents.isDestroyed() || signals.some(signal => !signal || signal.aborted) ||
      typeof sandboxLease?.authorize !== 'function' || typeof sandboxLease?.close !== 'function' ||
      !identity.every(key => nonempty(initial?.[key])) || initial.projectId !== project.projectId) {
    throw new Error('WORKBENCH_DENIED')
  }
  const bound = Object.fromEntries(identity.map(key => [key, initial[key]]))
  const queue = createApprovals()
  let revoked = false

  function navigation(details) {
    if (details?.isMainFrame !== false) revoke()
  }

  function revoke() {
    if (revoked) return
    revoked = true
    queue.revoke()
    for (const signal of signals) signal.removeEventListener('abort', revoke)
    contents.off('did-start-navigation', navigation)
    contents.off('render-process-gone', revoke)
    contents.off('destroyed', revoke)
    try { sandboxLease.close() } catch { /* authorization is already closed */ }
    try { project.revoke() } catch { /* authorization is already closed */ }
  }

  for (const signal of signals) signal.addEventListener('abort', revoke)
  contents.on('did-start-navigation', navigation)
  contents.on('render-process-gone', revoke)
  contents.on('destroyed', revoke)

  function leaseAllows(tool) {
    try {
      if (!revoked && sandboxLease.authorize(
        { runId, projectId: bound.projectId, accountId: bound.accountId },
        tool === 'patch' ? 'write' : 'read',
      ) === true && !revoked) return true
    } catch { /* a failed probe invalidates the review */ }
    revoke()
    return false
  }

  function snapshot(call) {
    if (revoked || !validCall(call)) return null
    try {
      const state = getState()
      if (contents.isDestroyed() || contents.id !== windowId || project.projectId !== bound.projectId ||
          signals.some(signal => signal.aborted) || identity.some(key => bound[key] !== state[key])) {
        revoke()
        return null
      }
      const { toolCallId, tool, path, patch } = call
      if (revoked || evaluate({ ...bound, tool }, { ...state.gates, project: true }) === 'deny') return null
      if (!leaseAllows(tool)) return null
      const gates = { ...state.gates, sandbox: true, project: true }
      const targetVersion = project.inspect(path)
      if (!nonempty(targetVersion) || revoked) return null
      const action = {
        ...bound, runId, windowId, toolCallId, tool, targetVersion,
        args: JSON.stringify({ path, patch }),
      }
      return { action, gates, path }
    } catch {
      revoke()
      return null
    }
  }

  function check(call) {
    const view = snapshot(call)
    if (!view) return { verdict: 'deny' }
    const verdict = evaluate(view.action, view.gates)
    if (verdict !== 'ask') return { verdict }
    const approvalId = queue.request(view.action, view.gates)
    return approvalId ? { verdict, approvalId } : { verdict: 'deny' }
  }

  function resolve(reply, call) {
    const view = snapshot(call)
    // Consume the pending review even when the target has disappeared.
    return queue.resolve(reply, view?.action, view?.gates)
  }

  // Main-process only. Consume the reply now and recheck the same locked read
  // immediately before handoff. Never persist or send this closure over IPC.
  function prepareRead(reply, call) {
    const view = snapshot(call)
    if (!queue.resolve(reply, view?.action, view?.gates) || view.action.tool !== 'read') return null
    const { toolCallId, targetVersion } = view.action
    const reviewed = { toolCallId, tool: 'read', path: view.path }
    let used = false
    return function take() {
      if (used) return false
      used = true
      const current = snapshot(reviewed)
      return current?.action.targetVersion === targetVersion &&
        evaluate(current.action, current.gates) === 'ask' && leaseAllows('read')
    }
  }

  return { check, resolve, prepareRead, revoke }
}

module.exports = { createAuthorization }
