const { readFileSync } = require('node:fs')
const { join } = require('node:path')

function validId(value) {
  return typeof value === 'string' && value.length <= 512 && value.trim() !== '' && !value.includes('\0')
}

function positive(value) {
  return Number.isSafeInteger(value) && value > 0
}

function createAssetIndex(db, write, filename) {
  db.exec(readFileSync(join(__dirname, 'schema.sql'), 'utf8'))
  // The entire additive migration shares the journal initialization transaction.
  if (!db.prepare('PRAGMA table_info(project_assets)').all().some(row => row.name === 'media_task_id')) {
    db.exec('ALTER TABLE project_assets ADD COLUMN media_task_id TEXT REFERENCES workbench_media(mediaTaskId)')
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS project_asset_output ON project_assets(media_task_id, output_index)')
  const source = db.prepare(`SELECT 1 FROM workbench_media m JOIN runs r ON r.run_id = m.runId
    AND r.profile_id = m.credentialRef AND r.project_id = m.projectId AND r.thread_id = m.threadId
    WHERE m.mediaTaskId = ? AND m.credentialRef = ? AND m.projectId = ? AND m.threadId = ?
    AND m.status IN ('saving','done')`)
  const reserve = require('./ledger.cjs').createReservation(db, write)
  const pending = require('./ledger.cjs').createPendingReader(db)
  const insert = db.prepare(`INSERT INTO project_assets
    (project_id, profile_id, thread_id, asset_id, output_index, storage, storage_id, mime, width, height, duration_ms, cover_id, media_task_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(project_id, asset_id) DO NOTHING`)
  const select = db.prepare(`SELECT project_id AS projectId, thread_id AS threadId, asset_id AS assetId,
    output_index AS outputIndex, storage, storage_id AS storageId, mime, width, height,
    duration_ms AS durationMs, cover_id AS coverId, media_task_id AS mediaTaskId FROM project_assets
    WHERE project_id = ? AND profile_id = ? AND removed_at IS NULL ORDER BY rowid`)
  const pageSize = 12
  const links = db.prepare(`SELECT project_id AS projectId, asset_id AS assetId, storage, storage_id AS storageId
    FROM project_assets WHERE project_id = ? AND profile_id = ? AND removed_at IS NULL ORDER BY rowid LIMIT ? OFFSET ?`)
  const existing = db.prepare(`SELECT 1 FROM project_assets WHERE project_id = ? AND profile_id = ?
    AND thread_id = ? AND asset_id = ? AND output_index = ? AND storage = ? AND storage_id = ?
    AND mime = ? AND width = ? AND height = ? AND duration_ms IS ? AND cover_id IS ? AND media_task_id IS ?`)
  const remove = db.prepare(`UPDATE project_assets SET removed_at = ?
    WHERE project_id = ? AND profile_id = ? AND asset_id = ? AND removed_at IS NULL`)

  // Only trusted main-process code may register an already verified media entity.
  return function forTask(principal, task) {
    const owner = principal()
    const { projectId, threadId, signal } = task?.() ?? {}
    if (owner === 'local' || ![owner, projectId, threadId].every(validId) || !signal || signal.aborted) throw Error('No active project')
    function check() {
      const current = task()
      if (signal.aborted || current?.signal !== signal || current.projectId !== projectId ||
        current.threadId !== threadId || principal() !== owner) throw Error('Stale project')
    }
    return {
      reserveMedia(job) {
        return reserve(check, owner, projectId, threadId, job)
      },
      pendingMedia() {
        check()
        return pending(owner, projectId, threadId)
      },
      page(index) {
        check()
        if (!Number.isSafeInteger(index) || index < 0 || !Number.isSafeInteger(index * pageSize)) throw Error('Invalid page')
        const rows = links.all(projectId, owner, pageSize + 1, index * pageSize)
        return { items: rows.slice(0, pageSize), more: rows.length > pageSize }
      },
      list() {
        check()
        return select.all(projectId, owner)
      },
      async bindLocal(verify) {
        let id
        const added = await this.bind(async () => {
          const asset = await verify()
          id = asset.assetId
          return asset
        })
        check()
        const row = db.prepare(`SELECT (SELECT count(*) FROM project_assets b WHERE b.project_id = a.project_id
          AND b.profile_id = a.profile_id AND b.removed_at IS NULL AND b.rowid < a.rowid) AS position
          FROM project_assets a WHERE project_id = ? AND profile_id = ? AND asset_id = ? AND removed_at IS NULL`)
          .get(projectId, owner, id)
        if (!row) throw Error('Unavailable asset')
        return { added, page: Math.floor(row.position / pageSize) }
      },
      bind(verify) {
        check()
        if (typeof verify !== 'function') throw Error('Media verification required')
        const { beginVerification, commitBinding } = require('./retention.cjs')
        const revision = beginVerification(filename)
        const result = verify()
        return result?.then ? Promise.resolve(result).then(register) : register(result)

        function register(asset) {
          const { assetId, outputIndex, storage, storageId, mime, width, height, durationMs = null, coverId = null, mediaTaskId = null } = asset
          const image = storage === 'images'
          if ((mediaTaskId !== null && !validId(mediaTaskId)) || asset.removedAt != null || !validId(assetId) || !validId(storageId) ||
            !Number.isSafeInteger(outputIndex) || outputIndex < 0 || !positive(width) || !positive(height) ||
            (!image && storage !== 'media') || !validId(mime) || !/^(image|video)\/[a-z0-9.+-]+$/.test(mime) ||
            image !== mime.startsWith('image/') || (durationMs !== null && (image || !positive(durationMs))) ||
            (coverId !== null && (image || !validId(coverId)))) throw Error('Invalid media reference')
          check()
          return commitBinding(filename, revision, storage, storageId, coverId, () => write(() => {
            if (mediaTaskId !== null && !source.get(mediaTaskId, owner, projectId, threadId)) throw Error('Unavailable media output')
            const values = [projectId, owner, threadId, assetId, outputIndex, storage, storageId, mime, width, height, durationMs, coverId, mediaTaskId]
            if (insert.run(...values).changes) return true
            // Replaying a completed registration must never resurrect a removed link.
            if (!existing.get(...values)) throw Error('Conflicting media reference')
            return false
          }))
        }
      },
      remove(assetId) {
        check()
        if (!validId(assetId)) throw Error('Invalid asset ID')
        return write(() => remove.run(Date.now(), projectId, owner, assetId).changes === 1)
      },
    }
  }
}

module.exports = { createAssetIndex }
