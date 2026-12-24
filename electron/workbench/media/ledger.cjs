// Recovery only proposes local work or a lookup. No state authorizes a new dispatch.
function recover(status, remoteTaskId) {
  if (['done', 'failed', 'canceled'].includes(status)) return 'stop'
  if (status === 'needs_auth') return 'reauthorize'
  if (status === 'saving') return 'save'
  if (typeof remoteTaskId === 'string' && remoteTaskId.trim()) return 'poll'
  if (['unknown', 'polling', 'submitting'].includes(status)) return 'reconcile'
  return 'review'
}

module.exports = { recover }
