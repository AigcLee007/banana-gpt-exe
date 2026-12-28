const { randomUUID } = require('node:crypto')

// Built-in only. One instance per live workspace/task. References are immutable
// project-library copies, never paths. No shell, network, model or write handle.
function documentSkill(read) {
  let grant
  function collect(refs) {
    let bytes = 0
    return refs.map(ref => {
      const { name, text } = read(ref)
      bytes += Buffer.byteLength(text)
      if (bytes > 131072) throw Error('BAD_REQUEST')
      return { name, text }
    })
  }
  return action => {
    const keys = Object.keys(action ?? {}).sort().join(',')
    if (keys === 'kind' && action.kind === 'status') return grant ?? null
    if (keys === 'kind,refs' && action.kind === 'grant') {
      const { refs } = action
      if (!Array.isArray(refs) || !refs.length || refs.length > 8 ||
          Array.from(refs).some(ref => typeof ref !== 'string' || !ref || ref.length > 128) ||
          new Set(refs).size !== refs.length) throw Error('BAD_REQUEST')
      collect(refs)
      grant = Object.freeze({ token: randomUUID(), refs: Object.freeze([...refs]) })
      return grant
    }
    if (!grant || keys !== 'kind,token' || action.token !== grant.token) throw Error('BAD_REQUEST')
    if (action.kind === 'revoke') {
      grant = undefined
      return null
    }
    if (action.kind !== 'run') throw Error('BAD_REQUEST')
    return collect(grant.refs)
  }
}
module.exports = { documentSkill }
