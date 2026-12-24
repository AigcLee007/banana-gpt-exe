const { readFileSync } = require('node:fs')
const { join } = require('node:path')

function validId(value) {
  return typeof value === 'string' && value.length <= 512 && value.trim() !== '' && !value.includes('\0')
}

function positive(value) {
  return Number.isSafeInteger(value) && value > 0
}

function createAssetIndex(db, write) {
  db.exec(readFileSync(join(__dirname, 'schema.sql'), 'utf8'))
  const pending = require('./ledger.cjs').createPendingReader(db)
  const insert = db.prepare(`INSERT INTO project_assets
    (project_id, profile_id, thread_id, asset_id, output_index, storage, storage_id, mime, width, height, duration_ms, cover_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(project_id, asset_id) DO NOTHING`)
  const select = db.prepare(`SELECT project_id AS projectId, thread_id AS threadId, asset_id AS assetId,
    output_index AS outputIndex, storage, storage_id AS storageId, mime, width, height,
    duration_ms AS durationMs, cover_id AS coverId FROM project_assets
    WHERE project_id = ? AND profile_id = ? AND removed_at IS NULL ORDER BY rowid`)
  const existing = db.prepare(`SELECT 1 FROM project_assets WHERE project_id = ? AND profile_id = ?
    AND thread_id = ? AND asset_id = ? AND output_index = ? AND storage = ? AND storage_id = ?
    AND mime = ? AND width = ? AND height = ? AND duration_ms IS ? AND cover_id IS ?`)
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
      pendingMedia() {
        check()
        return pending(owner, projectId, threadId)
      },
      list() {
        check()
        return select.all(projectId, owner)
      },
      bind(asset) {
        const { assetId, outputIndex, storage, storageId, mime, width, height, durationMs = null, coverId = null } = asset
        const image = storage === 'images'
        if (asset.removedAt != null || !validId(assetId) || !validId(storageId) ||
          !Number.isSafeInteger(outputIndex) || outputIndex < 0 || !positive(width) || !positive(height) ||
          (!image && storage !== 'media') || !validId(mime) || !/^(image|video)\/[a-z0-9.+-]+$/.test(mime) ||
          image !== mime.startsWith('image/') || (durationMs !== null && (image || !positive(durationMs))) ||
          (coverId !== null && (image || !validId(coverId)))) throw Error('Invalid media reference')
        check()
        return write(() => {
          const values = [projectId, owner, threadId, assetId, outputIndex, storage, storageId, mime, width, height, durationMs, coverId]
          if (insert.run(...values).changes) return true
          // Replaying a completed registration must never resurrect a removed link.
          if (!existing.get(...values)) throw Error('Conflicting media reference')
          return false
        })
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
