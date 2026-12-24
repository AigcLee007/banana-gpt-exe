const { statSync } = require('node:fs')

// The classic desktop entry shares IndexedDB but does not start the runtime.
// Never open a writable journal or interrupt runs during its orphan sweep.
function mayDelete(filename, storage, id) {
  if (!['images', 'media'].includes(storage) || (id !== null &&
    (typeof id !== 'string' || !id.trim() || id.length > 512 || id.includes('\0')))) throw Error('Invalid source')
  try { statSync(filename) } catch (error) {
    if (error.code === 'ENOENT') return true
    throw error
  }
  const { DatabaseSync } = require('node:sqlite')
  const db = new DatabaseSync(filename, { readOnly: true })
  try {
    db.exec('BEGIN')
    if (db.prepare('PRAGMA user_version').get().user_version !== 1) throw Error('Unknown journal')
    const tables = db.prepare(`SELECT name FROM sqlite_schema WHERE type='table' AND name IN ('project_assets','workbench_media')`).all()
    if (!tables.length && db.prepare("SELECT 1 FROM sqlite_schema WHERE name='runs'").get()) return true
    if (tables.length !== 2) throw Error('Incomplete media index')
    // During cross-store saves the final storage key may not be known yet.
    if (db.prepare("SELECT 1 FROM workbench_media WHERE status='saving' LIMIT 1").get()) return false
    const live = db.prepare(`SELECT 1 FROM project_assets WHERE removed_at IS NULL AND
      ((storage = ? AND (? IS NULL OR storage_id = ?)) OR
       (cover_id IS NOT NULL AND (? IS NULL OR cover_id = ?))) LIMIT 1`)
    return !live.get(storage, id, id, id, id)
  } finally { db.close() }
}
// Serialized with bind() on this desktop main thread. Keep overlapping operations
// separate. A lost renderer cannot safely imply that its IDB transaction finished.
const deleting = new Map()
function beginDelete(filename, storage, id, sender) {
  if (!mayDelete(filename, storage, id)) return null
  const token = require('node:crypto').randomUUID()
  deleting.set(token, { filename, storage, id, sender })
  return token
}
function finishDelete(token, sender) {
  const entry = deleting.get(token)
  return !!entry && entry.sender === sender && deleting.delete(token)
}
function checkBinding(filename, storage, storageId, coverId) {
  for (const entry of deleting.values()) {
    if (entry.filename !== filename) continue
    const matches = id => entry.id === null || entry.id === id
    if ((entry.storage === storage && matches(storageId)) || (coverId !== null && matches(coverId))) {
      throw Error('Media deletion in progress')
    }
  }
}
module.exports = { mayDelete, beginDelete, finishDelete, checkBinding }
