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
function createAuthorization({ runId, contents, project, getState, runSignal, accountSignal, projectSignal }) {
  const signals = [runSignal, accountSignal, projectSignal]
  const windowId = contents.id
  const initial = getState()
  if (!nonempty(runId) || !Number.isSafeInteger(windowId) || windowId <= 0 ||
      contents.isDestroyed() || signals.some(signal => !signal || signal.aborted) ||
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
    project.revoke()
  }

  for (const signal of signals) signal.addEventListener('abort', revoke)
  contents.on('did-start-navigation', navigation)
  contents.on('render-process-gone', revoke)
  contents.on('destroyed', revoke)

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
      const gates = { project: true, ...state.gates }
      if (revoked || evaluate({ ...bound, tool }, gates) === 'deny') return null
      const targetVersion = project.inspect(path)
      if (!nonempty(targetVersion) || revoked) return null
      const action = {
        ...bound, runId, windowId, toolCallId, tool, targetVersion,
        args: JSON.stringify({ path, patch }),
      }
      return { action, gates }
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

  return { check, resolve, revoke }
}

module.exports = { createAuthorization }
