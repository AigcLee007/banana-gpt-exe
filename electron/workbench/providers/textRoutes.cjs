const { buildCatalog } = require('./catalog.cjs')

// These existing site routes remain available for classic Agent and its text-only workflow.
const classic = [
  { modelId: 'gpt-6-astra', displayName: 'GPT-6 Astra' },
  { modelId: 'gpt-6.1-sol', displayName: 'GPT-6.1 Sol' },
].map(row => ({ ...row, protocol: 'responses', capabilities: ['text', 'stream'], engines: ['general'] }))

function textRoutes(verified) {
  const rows = [...classic.filter(item => !verified.some(row => row?.modelId === item.modelId)), ...verified]
  return buildCatalog(rows.map(row => ({ id: row?.modelId })), rows).filter(row =>
    row.engines.includes('general') && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,255}$/.test(row.modelId) &&
    row.displayName.length <= 100 && (!classic.some(item => item.modelId === row.modelId) || row.protocol === 'responses'))
}
module.exports = { classic, textRoutes }
