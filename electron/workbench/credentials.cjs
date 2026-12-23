const { createHash, randomUUID } = require('node:crypto')
const { existsSync, mkdirSync } = require('node:fs')
const { dirname } = require('node:path')
const { DatabaseSync } = require('node:sqlite')

function valid(value, max) {
  return typeof value === 'string' && value.length > 0 && value.length <= max &&
    value.trim() === value && !/[\x00-\x1f\x7f]/.test(value)
}

function snapshot({ profileId }, credentialRef) {
  if (!valid(profileId, 256) || !valid(credentialRef, 128)) throw new Error('CREDENTIAL_REQUIRED')
  return { profileId, credentialRef }
}

function canPersist(storage, platform) {
  try {
    if (!storage?.isEncryptionAvailable()) return false
    if (platform !== 'linux') return platform === 'win32' || platform === 'darwin'
    return ['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'].includes(storage.getSelectedStorageBackend())
  } catch {
    return false
  }
}

function describe({ profileId, credentialRef, apiKey }, persistent) {
  const mask = apiKey.length >= 12 ? '••••' + apiKey.slice(-4) : '••••'
  return { ...snapshot({ profileId }, credentialRef), mask, persistent }
}

function openVault({ filename, safeStorage, platform = process.platform }) {
  const memory = new Map()
  let db
  let closed = false

  function database() {
    if (db) return db
    mkdirSync(dirname(filename), { recursive: true, mode: 0o700 })
    const connection = new DatabaseSync(filename)
    try {
      connection.exec('PRAGMA secure_delete = ON')
      const { user_version: version } = connection.prepare('PRAGMA user_version').get()
      if (version === 0 && !connection.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get()) {
        connection.exec(`
          BEGIN IMMEDIATE;
          CREATE TABLE credentials(
            id INTEGER PRIMARY KEY, profile_id TEXT NOT NULL, origin TEXT NOT NULL,
            ref TEXT NOT NULL UNIQUE, ciphertext BLOB NOT NULL
          );
          CREATE INDEX credential_scope ON credentials(profile_id, origin, id);
          PRAGMA user_version = 1;
          COMMIT;
        `)
      } else if (version !== 1) {
        throw new Error('Unsupported credential database')
      }
      connection.exec(`CREATE TABLE IF NOT EXISTS superseded(
        ref TEXT PRIMARY KEY REFERENCES credentials(ref) ON DELETE CASCADE
      )`)
      connection.exec(`CREATE TABLE IF NOT EXISTS frozen_sources(
        source_hash TEXT PRIMARY KEY, ref TEXT UNIQUE NOT NULL REFERENCES credentials(ref) ON DELETE CASCADE
      )`)
      connection.exec(`CREATE TABLE IF NOT EXISTS h3_submissions(
        local_hash TEXT PRIMARY KEY, created INTEGER NOT NULL, receipt BLOB
      )`)
      db = connection
      return db
    } catch (error) {
      connection.close()
      throw error
    }
  }

  function checkScope({ profileId, origin }) {
    if (closed) throw new Error('CREDENTIAL_UNAVAILABLE')
    if (!valid(profileId, 256) || !valid(origin, 2048) || !/^https?:\/\//.test(origin) ||
        !URL.canParse(origin) || new URL(origin).origin !== origin) {
      throw new Error('CREDENTIAL_REQUIRED')
    }
  }

  // Verify the encrypted scope and version, even when SQLite already matched the index.
  function read({ profileId, origin }, ref) {
    const row = ref
      ? database().prepare('SELECT ref, ciphertext FROM credentials WHERE profile_id=? AND origin=? AND ref=?')
        .get(profileId, origin, ref)
      : database().prepare(`SELECT ref, ciphertext FROM credentials WHERE profile_id=? AND origin=?
          AND ref NOT LIKE 'frozen:%' AND ref NOT IN (SELECT ref FROM superseded) ORDER BY id DESC LIMIT 1`)
        .get(profileId, origin)
    if (!row) return null
    const record = JSON.parse(safeStorage.decryptString(Buffer.from(row.ciphertext)))
    if (record.profileId !== profileId || record.origin !== origin || record.credentialRef !== row.ref ||
        row.ref.startsWith('frozen:') !== valid(record.sourceId, 512) ||
        !valid(record.apiKey, 8192)) throw new Error('CREDENTIAL_UNAVAILABLE')
    return record
  }

  // The source index alone is not proof of ownership. Check the encrypted binding too.
  function frozen(scope, sourceId) {
    checkScope(scope)
    if (!valid(sourceId, 512)) throw Error('CREDENTIAL_REQUIRED')
    if (!db && !existsSync(filename)) return null
    try {
      const hash = createHash('sha256').update(sourceId).digest('hex')
      const binding = database().prepare('SELECT ref FROM frozen_sources WHERE source_hash=?').get(hash)
      if (!binding) return null
      if (!canPersist(safeStorage, platform)) throw Error()
      const record = read(scope, binding.ref)
      if (record?.sourceId !== sourceId) throw Error()
      return record.apiKey
    } catch {
      throw Error('CREDENTIAL_UNAVAILABLE')
    }
  }

  function freeze({ profileId, origin, apiKey, sourceId }) {
    checkScope({ profileId, origin })
    if (!valid(sourceId, 512) || !valid(apiKey, 8192)) throw new Error('CREDENTIAL_REQUIRED')
    if (!canPersist(safeStorage, platform)) throw new Error('CREDENTIAL_UNAVAILABLE')
    const sourceHash = createHash('sha256').update(sourceId).digest('hex')
    try {
      database().exec('BEGIN IMMEDIATE')
      const binding = db.prepare('SELECT ref FROM frozen_sources WHERE source_hash=?').get(sourceHash)
      const credentialRef = binding?.ref ?? 'frozen:' + randomUUID()
      const record = { profileId, origin, apiKey, sourceId, credentialRef }
      if (!binding) {
        insert(record, encrypt(record))
        // Older vault readers must also skip historical tasks when choosing an account.
        db.prepare('INSERT INTO superseded(ref) VALUES (?)').run(credentialRef)
        db.prepare('INSERT INTO frozen_sources(source_hash, ref) VALUES (?, ?)').run(sourceHash, credentialRef)
      }
      const stored = read(record, credentialRef)
      if (stored?.sourceId !== sourceId || stored.apiKey !== apiKey) throw new Error('Frozen credential mismatch')
      db.exec('COMMIT')
      return describe(stored, true)
    } catch {
      if (db?.isTransaction) db.exec('ROLLBACK')
      throw new Error('CREDENTIAL_UNAVAILABLE')
    }
  }

  function encrypt(record) {
    const plaintext = JSON.stringify(record)
    const encrypted = safeStorage.encryptString(plaintext)
    if (!Buffer.isBuffer(encrypted) || !encrypted.length || encrypted.includes(plaintext) ||
        (record.apiKey.length >= 8 && encrypted.includes(record.apiKey))) {
      throw new Error('Invalid encryption result')
    }
    return encrypted
  }

  // The ciphertext travels with exactly one local video record. No separate
  // secret is left behind if the IndexedDB transaction aborts or the row is deleted.
  function openTask(sourceId, sealed) {
    try {
      if (closed || !canPersist(safeStorage, platform) || !valid(sourceId, 512) ||
          !valid(sealed, 32768) || !sealed.startsWith('v1:')) throw Error()
      const bytes = Buffer.from(sealed.slice(3), 'base64')
      if ('v1:' + bytes.toString('base64') !== sealed) throw Error()
      const record = JSON.parse(safeStorage.decryptString(bytes))
      if (record.kind !== 'h3-task-v1' || record.sourceId !== sourceId ||
          typeof record.apiKey !== 'string' || !/^[!-~]{1,8192}$/.test(record.apiKey)) throw Error()
      return record.apiKey
    } catch {
      throw Error('CREDENTIAL_UNAVAILABLE')
    }
  }

  function sealTask(sourceId, apiKey) {
    try {
      if (closed || !canPersist(safeStorage, platform)) throw Error()
      const bytes = encrypt({ kind: 'h3-task-v1', sourceId, apiKey })
      const sealed = 'v1:' + bytes.toString('base64')
      if (openTask(sourceId, sealed) !== apiKey) throw Error()
      return sealed
    } catch {
      throw Error('CREDENTIAL_UNAVAILABLE')
    }
  }

  function insert({ profileId, origin, credentialRef }, encrypted) {
    db.prepare('INSERT INTO credentials(profile_id, origin, ref, ciphertext) VALUES (?, ?, ?, ?)')
      .run(profileId, origin, credentialRef, encrypted)
  }

  function save({ profileId, origin, apiKey }, requirePersistent = false) {
    checkScope({ profileId, origin })
    if (!valid(apiKey, 8192)) throw new Error('CREDENTIAL_REQUIRED')
    const credentialRef = randomUUID()
    const record = { profileId, origin, credentialRef, apiKey }
    if (!canPersist(safeStorage, platform)) {
      if (requirePersistent) throw new Error('CREDENTIAL_UNAVAILABLE')
      // Keep historical references valid for existing jobs, never reactivate the old account on restart.
      if (db || existsSync(filename)) {
        database().prepare(`INSERT OR IGNORE INTO superseded(ref)
          SELECT ref FROM credentials WHERE profile_id=? AND origin=?`).run(profileId, origin)
      }
      memory.set(credentialRef, record)
      return describe(record, false)
    }
    try {
      const encrypted = encrypt(record)
      database().exec('BEGIN IMMEDIATE')
      insert(record, encrypted)
      if (read(record, credentialRef)?.apiKey !== apiKey) throw new Error('Readback failed')
      db.exec('COMMIT')
    } catch {
      if (db?.isTransaction) db.exec('ROLLBACK')
      throw new Error('CREDENTIAL_UNAVAILABLE')
    }
    // Older in-memory versions remain resolvable by exact reference only.
    for (const item of memory.values()) {
      if (item.profileId === profileId && item.origin === origin) item.superseded = true
    }
    return describe(record, true)
  }

  function latest(scope) {
    checkScope(scope)
    let current
    for (const item of memory.values()) {
      if (item.profileId === scope.profileId && item.origin === scope.origin && !item.superseded) current = item
    }
    if (current) return describe(current, false)
    if (!canPersist(safeStorage, platform) || (!db && !existsSync(filename))) return null
    try {
      const record = read(scope)
      return record && describe(record, true)
    } catch {
      throw new Error('CREDENTIAL_UNAVAILABLE')
    }
  }

  // Main process only. Never expose this method through preload.
  function resolve({ profileId, origin, credentialRef }) {
    checkScope({ profileId, origin })
    if (!valid(credentialRef, 128)) throw new Error('CREDENTIAL_UNAVAILABLE')
    const item = memory.get(credentialRef)
    if (item?.profileId === profileId && item.origin === origin) return item.apiKey
    try {
      if (canPersist(safeStorage, platform)) {
        const record = read({ profileId, origin }, credentialRef)
        if (record) return record.apiKey
      }
    } catch {
      // Provider errors may contain confidential input.
    }
    throw new Error('CREDENTIAL_UNAVAILABLE')
  }

  function forget({ profileId, origin }) {
    checkScope({ profileId, origin })
    if (db || existsSync(filename)) {
      database().prepare('DELETE FROM credentials WHERE profile_id=? AND origin=?').run(profileId, origin)
    }
    for (const [ref, item] of memory) {
      if (item.profileId === profileId && item.origin === origin) memory.delete(ref)
    }
  }

  function close() {
    closed = true
    memory.clear()
    if (db?.isOpen) db.close()
  }

  // Keep only a non-reversible local ID marker after the recovery window.
  const receiptWindow = 7 * 24 * 60 * 60 * 1000
  function localHash(localId) {
    if (closed) throw Error('CREDENTIAL_UNAVAILABLE')
    return createHash('sha256').update('h3:' + localId).digest('hex')
  }
  function reserveH3(localId) {
    const hash = localHash(localId)
    const store = database()
    store.prepare('UPDATE h3_submissions SET receipt=NULL WHERE receipt IS NOT NULL AND created < ?')
      .run(Date.now() - receiptWindow)
    return store.prepare('INSERT INTO h3_submissions(local_hash, created) VALUES (?,?) ON CONFLICT DO NOTHING')
      .run(hash, Date.now()).changes === 1
  }
  function saveReceipt({ localId, profileId }, remoteId) {
    const hash = localHash(localId)
    if (!canPersist(safeStorage, platform)) throw Error('CREDENTIAL_UNAVAILABLE')
    const bytes = safeStorage.encryptString(JSON.stringify({ kind:'h3-receipt-v1', localId, profileId, remoteId }))
    if (!Buffer.isBuffer(bytes) || bytes.includes('"remoteId":')) throw Error('CREDENTIAL_UNAVAILABLE')
    database().prepare('UPDATE h3_submissions SET receipt=? WHERE local_hash=?').run(bytes, hash)
  }
  function h3Receipt({ localId, profileId }) {
    const hash = localHash(localId)
    if (!existsSync(filename) || !canPersist(safeStorage, platform)) return null
    const row = database().prepare('SELECT receipt FROM h3_submissions WHERE local_hash=? AND created >= ?')
      .get(hash, Date.now() - receiptWindow)
    if (!row?.receipt) return null
    const record = JSON.parse(safeStorage.decryptString(Buffer.from(row.receipt)))
    return record.kind === 'h3-receipt-v1' && record.localId === localId && record.profileId === profileId &&
      typeof record.remoteId === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(record.remoteId) ? record.remoteId : null
  }

  function workspace(scope) {
    const active = latest(scope)
    if (!active?.persistent) throw Error('CREDENTIAL_UNAVAILABLE')
    const key = resolve({ ...scope, credentialRef: active.credentialRef })
    return require('./workspaceStorage.cjs').workspaceStorage(database(), safeStorage, scope, key)
  }
  return { workspace, reserveH3, saveReceipt, h3Receipt, save, freeze, frozen, sealTask, openTask, latest, resolve, forget, close }
}

module.exports = { snapshot, openVault }
