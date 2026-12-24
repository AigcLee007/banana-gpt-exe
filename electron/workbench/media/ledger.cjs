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

// Main-process only. Approval rows currently come exclusively from offline fixtures.
// A reservation never sends a request or grants permission to repeat a dispatch.
function createReservation(db, write) {
  const approval = db.prepare(`SELECT b.limitMilli FROM media_approvals a
    JOIN media_run_budgets b ON b.runId=a.runId JOIN runs r ON r.run_id=a.runId
    WHERE a.runId=? AND a.approvedActionId=? AND a.ordinal=? AND a.revokedAt IS NULL
    AND a.mediaModelId=? AND a.adapter=? AND a.requestRevision=? AND a.priceRevision=? AND a.costMilli=?
    AND r.profile_id=? AND r.project_id=? AND r.thread_id=? AND r.state='run.started'`)
  const existing = db.prepare(`SELECT * FROM workbench_media WHERE runId=? AND ordinal=?
    AND (approvedActionId=? OR toolCallId=?)`)
  const amounts = db.prepare('SELECT heldMilli, chargedMilli FROM workbench_media WHERE runId=?')
  const insert = db.prepare(`INSERT INTO workbench_media
    (mediaTaskId, projectId, threadId, runId, toolCallId, ordinal, profileId, credentialRef,
    mediaModelId, adapter, requestRevision, approvedActionId, status, heldMilli, localTaskId)
    VALUES (?,?,?,?,?,?,'workbench',?,?,?,?,?,'reserved',?,?)`)
  return (check, owner, project, thread, job) => {
    const { runId, toolCallId, ordinal, approvedActionId, mediaModelId, adapter, requestRevision, priceRevision, costMilli } = job
    if (![runId, toolCallId, approvedActionId, mediaModelId, adapter, requestRevision, priceRevision].every(
      id => typeof id === 'string' && id.trim() && id.length <= 512 && !id.includes('\0')) ||
      !Number.isSafeInteger(ordinal) || ordinal < 0 || !Number.isSafeInteger(costMilli) || costMilli <= 0) throw Error('Invalid reservation')
    return write(() => {
      check()
      const grant = approval.get(runId, approvedActionId, ordinal, mediaModelId, adapter, requestRevision, priceRevision,
        costMilli, owner, project, thread)
      if (!grant) throw Error('Missing media approval')
      const rows = existing.all(runId, ordinal, approvedActionId, toolCallId)
      if (rows.length) {
        const row = rows[0]
        if (rows.length !== 1 || row.approvedActionId !== approvedActionId || row.requestRevision !== requestRevision ||
          row.mediaModelId !== mediaModelId || row.adapter !== adapter || row.credentialRef !== owner ||
          row.projectId !== project || row.threadId !== thread) throw Error('Conflicting reservation')
        return { mediaTaskId: row.mediaTaskId, created: false }
      }
      let left = grant.limitMilli
      for (const row of amounts.iterate(runId)) {
        left -= row.heldMilli
        left -= row.chargedMilli ?? 0
        if (left < costMilli) throw Error('Insufficient media budget')
      }
      if (left < costMilli) throw Error('Insufficient media budget')
      const { randomUUID } = require('node:crypto')
      const mediaTaskId = randomUUID()
      insert.run(mediaTaskId, project, thread, runId, toolCallId, ordinal, owner, mediaModelId, adapter,
        requestRevision, approvedActionId, costMilli, randomUUID())
      return { mediaTaskId, created: true }
    })
  }
}

module.exports = { recover, createPendingReader, createReservation }
