const checks = ['project', 'workspace', 'account', 'model', 'system', 'budget', 'sandbox']
const reads = ['read', 'list', 'diff']
const reviewed = ['patch', 'shell', 'gitWrite', 'network', 'browser', 'desktop', 'media', 'mcp', 'export']

function verdict({ mode, permission, tool, allowed }) {
  if (allowed !== true || !['plan', 'agent', 'code'].includes(mode)) return 'deny'
  if (!['default', 'readOnly', 'ask'].includes(permission)) return 'deny'
  if (reads.includes(tool)) return permission === 'ask' ? 'ask' : 'allow'
  if (mode === 'plan' || permission === 'readOnly') return 'deny'
  return reviewed.includes(tool) ? 'ask' : 'deny'
}

// Only the main process supplies checks. Never spread tool input into them.
function evaluate({ mode, permission, tool }, gates) {
  const allowed = checks.every(key => gates && Object.hasOwn(gates, key) && gates[key] === true)
  return verdict({ mode, permission, tool, allowed })
}

module.exports = { verdict, evaluate }
