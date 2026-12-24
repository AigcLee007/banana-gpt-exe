export const protocols = ['responses', 'messages', 'gemini']
const common = ['authorized', 'denied', 'revoked', 'native', 'usageRights', 'stream',
  'twoTools', 'cancel', 'disconnect', 'billing']
export function blankReport(protocol) {
  if (!protocols.includes(protocol)) throw Error('unsupported protocol')
  const codex = protocol === 'responses'
  const fields = codex ? [...common, 'codexApproval', 'codexDenial', 'codexInterrupt', 'codexResume'] : common
  return { protocol, modelId: '', evidenceId: '', ...(codex ? { codexVersion: '' } : {}),
    checks: Object.fromEntries(fields.map(field => [field, false])) }
}
