const { buildCatalog } = require('./catalog.cjs')

function createDirectory(currentRevision, load, now = Date.now) {
  const cache = new Map()
  const clear = profileId => cache.delete(profileId)

  async function listModels({ profileId, refresh = false }) {
    const revision = currentRevision(profileId)
    if (!revision) {
      clear(profileId)
      throw Error('NO_CREDENTIAL')
    }
    let entry = cache.get(profileId)
    if (entry?.revision !== revision || (!entry.pending && (refresh || entry.until <= now()))) {
      entry = { revision }
      cache.set(profileId, entry)
      entry.pending = (async () => {
        const { allowed, verified } = await load(profileId, revision)
        entry.rows = buildCatalog(allowed, verified)
        entry.until = now() + 300000
      })()
    }
    try {
      if (entry.pending) await entry.pending
      entry.pending = null
      if (cache.get(profileId) !== entry || currentRevision(profileId) !== revision) {
        throw Error('STALE_PROFILE')
      }
      return structuredClone(entry.rows)
    } catch (error) {
      if (cache.get(profileId) === entry) clear(profileId)
      throw error
    }
  }
  async function resolveModel({ profileId, modelId }) {
    const rows = await listModels({ profileId, refresh: true })
    const selected = rows.find(row => row.modelId === modelId)
    if (!selected) throw Error('MODEL_UNAVAILABLE')
    return selected
  }
  return { clear, listModels, resolveModel }
}
module.exports = { createDirectory }
