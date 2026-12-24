// Recovery only proposes local work or a lookup. No state authorizes a new dispatch.
function recover(status, remoteTaskId) {
  if (['done', 'failed', 'canceled'].includes(status)) return 'stop'
  if (status === 'needs_auth') return 'reauthorize'
  if (status === 'saving') return 'save'
  if (typeof remoteTaskId === 'string' && remoteTaskId.trim()) return 'poll'
  if (['unknown', 'polling', 'submitting'].includes(status)) return 'reconcile'
  return 'review'
}

// A stopped parent run can still have outstanding charges. Never filter on runs.state.
function createPendingReader(db) {
  const pending = db.prepare(`SELECT mediaTaskId, localTaskId, remoteTaskId, heldMilli, status
    FROM workbench_media AS m JOIN runs AS r ON r.run_id = m.runId
    AND r.project_id = m.projectId AND r.thread_id = m.threadId AND r.profile_id = m.credentialRef
    WHERE m.credentialRef = ? AND m.projectId = ? AND m.threadId = ?
    AND m.status NOT IN ('done','failed','canceled') ORDER BY m.rowid`)
  return (owner, project, thread) => pending.all(owner, project, thread).map(job => ({
    ...job, action: recover(job.status, job.remoteTaskId),
  }))
}

module.exports = { recover, createPendingReader }
