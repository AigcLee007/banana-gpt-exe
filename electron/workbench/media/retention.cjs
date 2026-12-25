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
// Classic mode never writes the runtime journal. Both processes take this
// sidecar lock first, including while committing a new journal reference.
const { randomUUID } = require('node:crypto')
const deleting = new Map()
function guarded(filename, operation) {
  require('node:fs').mkdirSync(require('node:path').dirname(filename), { recursive: true })
  const { DatabaseSync } = require('node:sqlite')
  const db = new DatabaseSync(filename + '.retention')
  try {
    db.exec(`PRAGMA busy_timeout=500;
      BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS pending(token TEXT PRIMARY KEY, pid INTEGER NOT NULL,
        storage TEXT NOT NULL, source TEXT) STRICT;
      CREATE TABLE IF NOT EXISTS revision(id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL) STRICT;
      INSERT OR IGNORE INTO revision VALUES(1, hex(randomblob(16)))`)
    const result = operation(db)
    db.exec('COMMIT')
    return result
  } finally { db.close() }
}

function advance(db) {
  db.exec('UPDATE revision SET value=hex(randomblob(16)) WHERE id=1')
}

function beginDelete(filename, storage, id, sender) {
  const token = guarded(filename, db => {
    if (!mayDelete(filename, storage, id)) return null
    const key = randomUUID()
    db.prepare('INSERT INTO pending VALUES(?,?,?,?)').run(key, process.pid, storage, id)
    advance(db)
    return key
  })
  if (token) deleting.set(token, { filename, sender })
  return token
}
function finishDelete(token, sender) {
  const entry = deleting.get(token)
  if (!entry || entry.sender !== sender) return false
  const finished = guarded(entry.filename, db => {
    if (!db.prepare('DELETE FROM pending WHERE token=? AND pid=?').run(token, process.pid).changes) return false
    advance(db)
    return true
  })
  deleting.delete(token)
  return finished
}

function beginVerification(filename) {
  return guarded(filename, db => {
    // A renderer disconnect or timeout does not imply its IDB transaction ended.
    // Probe with signal zero only. Keep guards when liveness is uncertain.
    for (const { pid } of db.prepare('SELECT DISTINCT pid FROM pending').all()) {
      if (pid === process.pid || !Number.isSafeInteger(pid) || pid <= 0) continue
      try { process.kill(pid, 0) } catch (error) {
        if (error.code !== 'ESRCH') continue
        db.prepare('DELETE FROM pending WHERE pid=?').run(pid)
        advance(db)
      }
    }
    return db.prepare('SELECT value FROM revision WHERE id=1').get().value
  })
}

function commitBinding(filename, revision, storage, storageId, coverId, commit) {
  return guarded(filename, db => {
    if (db.prepare('SELECT value FROM revision WHERE id=1').get().value !== revision) {
      throw Error('Media deletion changed during verification')
    }
    const conflict = db.prepare(`SELECT 1 FROM pending WHERE
      (storage=? AND (source IS NULL OR source=?)) OR
      (? IS NOT NULL AND (source IS NULL OR source=?)) LIMIT 1`)
    if (conflict.get(storage, storageId, coverId, coverId)) throw Error('Media deletion in progress')
    return commit()
  })
}
module.exports = { mayDelete, beginDelete, finishDelete, beginVerification, commitBinding }
