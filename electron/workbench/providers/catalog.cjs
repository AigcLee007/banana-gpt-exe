// electron/workbench/providers/catalog.cjs
const unique = list => Array.isArray(list) ? [...new Set(list)] : []
function buildCatalog(allowed, verified) {
  if (!Array.isArray(allowed) || !Array.isArray(verified)) throw Error('BAD_CATALOG')
  const ids = new Set(allowed.map(r => r?.id))
  const counts = new Map()
  for (const row of verified) counts.set(row?.modelId, (counts.get(row?.modelId) ?? 0) + 1)
  const result = []
  for (const row of verified) {
    const { modelId, displayName, protocol } = row ?? {}
    if (typeof modelId !== 'string' || !modelId.trim() || !ids.has(modelId)) continue
    if (counts.get(modelId) !== 1) continue
    if (typeof displayName !== 'string' || !displayName.trim()) continue
    if (!['responses', 'messages', 'gemini'].includes(protocol)) continue
    const capabilities = unique(row.capabilities).filter(c =>
      ['text', 'stream', 'tools', 'vision', 'thinking', 'computerUse'].includes(c))
    if (!capabilities.includes('text') || !capabilities.includes('stream')) continue
    const engines = unique(row.engines).filter(e =>
      e === 'general' || (e === 'codex' && protocol === 'responses' && capabilities.includes('tools')))
    if (engines.length) result.push({ modelId, displayName, protocol, capabilities, engines })
  }
  return result
}
module.exports = { buildCatalog }
