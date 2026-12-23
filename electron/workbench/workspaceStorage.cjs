const { createHmac, randomBytes } = require('node:crypto')

const exact = (obj, keys) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
  Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj, k))
const id = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value)
const text = value => typeof value === 'string' && value.length <= 2097152
function validWorkspace(data) {
  if (!exact(data, ['active', 'projects', 'tasks']) || !Array.isArray(data.projects) || !Array.isArray(data.tasks) ||
      data.projects.length > 500 || data.tasks.length > 5000) return false
  const projects = new Set(), tasks = new Set()
  for (const p of data.projects) {
    if (!exact(p, ['id', 'name']) || !id(p.id) || projects.has(p.id) || typeof p.name !== 'string' ||
        !p.name.trim() || p.name.length > 80) return false
    projects.add(p.id)
  }
  for (const task of data.tasks) {
    if (!exact(task, ['id', 'project', 'draft', 'turns']) || !id(task.id) || tasks.has(task.id) ||
        !projects.has(task.project) || !text(task.draft) || !Array.isArray(task.turns)) return false
    tasks.add(task.id)
    for (const turn of task.turns) {
      if (!exact(turn, ['prompt', 'answer', 'status', 'error']) || !text(turn.prompt) || !text(turn.answer) ||
          !text(turn.error) || !['running', 'done', 'error'].includes(turn.status)) return false
    }
  }
  return tasks.has(data.active) && Buffer.byteLength(JSON.stringify(data)) <= 16 * 1024 * 1024
}

// Only the main process can derive the partition. No credential reference, mask
// or renderer-supplied path is used as the durable workspace identity.
function workspaceStorage(db, storage, scope, key) {
  db.exec(`CREATE TABLE IF NOT EXISTS workspace_seed(id INTEGER PRIMARY KEY CHECK(id=1), sealed BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS workspace_snapshots(owner TEXT PRIMARY KEY, sealed BLOB NOT NULL)`)
  const unseal = bytes => storage.decryptString(Buffer.from(bytes))
  function seal(plain) {
    const bytes = storage.encryptString(plain)
    if (!Buffer.isBuffer(bytes) || bytes.includes(plain) || unseal(bytes) !== plain) throw Error('CREDENTIAL_UNAVAILABLE')
    return bytes
  }
  const row = db.prepare('SELECT sealed FROM workspace_seed WHERE id=1').get()
  if (!row && db.prepare('SELECT 1 FROM workspace_snapshots LIMIT 1').get()) throw Error('CREDENTIAL_UNAVAILABLE')
  const seed = row ? unseal(row.sealed) : randomBytes(32).toString('hex')
  if (!/^[0-9a-f]{64}$/.test(seed)) throw Error('CREDENTIAL_UNAVAILABLE')
  if (!row) db.prepare('INSERT INTO workspace_seed VALUES(1, ?)').run(seal(seed))
  const owner = createHmac('sha256', seed).update(JSON.stringify([scope.origin, scope.profileId, key])).digest('hex')
  function read() {
    const row = db.prepare('SELECT sealed FROM workspace_snapshots WHERE owner=?').get(owner)
    if (!row) return null
    const record = JSON.parse(unseal(row.sealed))
    if (record.version !== 1 || record.owner !== owner || !validWorkspace(record.data)) throw Error('CREDENTIAL_UNAVAILABLE')
    return record.data
  }
  function write(data) {
    if (!validWorkspace(data)) throw Error('BAD_REQUEST')
    const tasks = data.tasks.map(task => task.draft.includes(key) ? { ...task, draft: '' } : task)
    const bytes = seal(JSON.stringify({ version: 1, owner, data: { ...data, tasks } }))
    db.prepare('INSERT INTO workspace_snapshots VALUES(?, ?) ON CONFLICT(owner) DO UPDATE SET sealed=excluded.sealed').run(owner, bytes)
  }
  return { read, write }
}
module.exports = { workspaceStorage }
