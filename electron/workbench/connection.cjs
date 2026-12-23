const { origin, fetchModels, fetchH3, validH3 } = require('./transport.cjs')
const { createDirectory } = require('./providers/directory.cjs')

const scope = { origin, profileId: 'workbench' }
const display = item => item && ({ mask: item.mask, persistent: item.persistent })

// Never infer protocols from model names. Populate verified only after gateway qualification.
function createConnection({ vault, request = globalThis.fetch, verified = [], revoke }) {
  let controller = new AbortController()
  let seed = null
  let authorized = 0
  const current = () => vault.latest(scope)
  const directory = createDirectory(
    id => id === scope.profileId && current()?.credentialRef,
    async (_id, revision) => {
      const signal = controller.signal
      const allowed = seed?.revision === revision ? seed.allowed :
        await fetchModels(vault.resolve({ ...scope, credentialRef: revision }), request, signal)
      if (signal.aborted) throw Error('STALE_PROFILE')
      authorized = allowed.length
      return { allowed, verified }
    },
  )

  function invalidate() {
    controller.abort()
    controller = new AbortController()
    seed = null
    authorized = 0
    directory.clear(scope.profileId)
  }

  async function refresh() {
    const signal = controller.signal
    const models = await directory.listModels({ profileId: scope.profileId, refresh: true })
    if (signal.aborted) throw Error('STALE_PROFILE')
    return { ...display(current()), authorized, models }
  }

  return {
    principal: () => current()?.credentialRef ?? 'local',
    status: () => display(current()),
    async connect(key) {
      invalidate()
      const signal = controller.signal
      const allowed = await fetchModels(key, request, signal)
      if (signal.aborted) throw Error('STALE_PROFILE')
      let previous
      let unchanged = false
      try {
        previous = current()
        unchanged = Boolean(previous && vault.resolve({ ...scope, credentialRef: previous.credentialRef }) === key)
      } catch (error) {
        // A damaged prior version must not block saving a freshly verified replacement.
        if (error?.message !== 'CREDENTIAL_UNAVAILABLE') throw error
      }
      const item = unchanged ? previous : vault.save({ ...scope, apiKey: key })
      if (!unchanged) revoke()
      seed = { revision: item.credentialRef, allowed }
      try {
        const result = await refresh()
        return unchanged ? { ...result, unchanged: true } : result
      } finally {
        if (!signal.aborted) seed = null
      }
    },
    async pollH3(task) {
      if (!validH3(task)) throw Error('BAD_REQUEST')
      const active = current()
      if (!active) throw Error('NO_CREDENTIAL')
      if (!active.persistent) throw Error('CREDENTIAL_UNAVAILABLE')
      const apiKey = vault.resolve({ ...scope, credentialRef: active.credentialRef })
      if (apiKey !== task.apiKey) throw Error('PROFILE_MISMATCH')
      const binding = JSON.stringify([task.profileId, task.localId, task.remoteId])
      const sourceId = 'h3:' + require('node:crypto').createHash('sha256').update(binding).digest('hex')
      const { credentialRef } = vault.freeze({ ...scope, apiKey, sourceId })
      const signal = controller.signal
      const key = vault.resolve({ ...scope, credentialRef })
      const result = await fetchH3(task.remoteId, key, request, signal)
      if (signal.aborted || current()?.credentialRef !== active.credentialRef) throw Error('STALE_PROFILE')
      return result
    },
    refresh,
    listModels: directory.listModels,
    disconnect() {
      invalidate()
      vault.forget(scope)
      revoke()
    },
    invalidate,
    close() {
      invalidate()
      vault.close()
    },
  }
}
module.exports = { createConnection }
