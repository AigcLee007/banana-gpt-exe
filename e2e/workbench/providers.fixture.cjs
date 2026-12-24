// Isolated Electron test entry. No runtime switches for unqualified providers.
const rows = require('../../electron/workbench/providers/verified.cjs')
for (const [modelId, displayName, protocol] of [
  ['offline-claude', 'Claude Sonnet', 'messages'], ['offline-gemini', 'Gemini Pro', 'gemini'],
]) rows.push({ modelId, displayName, protocol, capabilities: ['text', 'stream'], engines: ['general'] })
require('../../electron/main.cjs')
