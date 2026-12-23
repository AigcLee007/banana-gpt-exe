const { createHmac, randomBytes, randomUUID } = require('node:crypto')

const exact = (obj, keys) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
  Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj, k))
const id = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value)
const text = value => typeof value === 'string' && value.length <= 2097152
const maxBytes = 16 * 1024 * 1024
const size = value => Buffer.byteLength(JSON.stringify(value))
function workspaceSize(data) {
  if (!exact(data, ['active', 'projects', 'tasks']) || !Array.isArray(data.projects) || !Array.isArray(data.tasks) ||
      data.projects.length > 500 || data.tasks.length > 5000) return false
  const projects = new Set(), tasks = new Set(), archived = new Set()
  for (const p of data.projects) {
    if (!p || !exact(p, ['id', 'name', ...['pinned', 'archived'].filter(k => Object.hasOwn(p, k))]) ||
        ('pinned' in p && typeof p.pinned !== 'boolean') || ('archived' in p && typeof p.archived !== 'boolean') ||
        !id(p.id) || projects.has(p.id) || typeof p.name !== 'string' ||
        !p.name.trim() || p.name.length > 80) return false
    projects.add(p.id)
    if (p.archived) archived.add(p.id)
  }
  for (const task of data.tasks) {
    if (!task || !exact(task, ['id', 'project', 'draft', 'turns', ...['title', 'archived', 'opened'].filter(k => Object.hasOwn(task, k))]) ||
        ('title' in task && (typeof task.title !== 'string' || !task.title.trim() || task.title.length > 80)) ||
        ('opened' in task && (!Number.isSafeInteger(task.opened) || task.opened < 0)) ||
        ('archived' in task && (typeof task.archived !== 'boolean' || (task.archived && task.id === data.active))) ||
        !id(task.id) || tasks.has(task.id) || (archived.has(task.project) && data.active === task.id) ||
        !projects.has(task.project) || !text(task.draft) || !Array.isArray(task.turns)) return false
    tasks.add(task.id)
    for (const turn of task.turns) {
      if (!exact(turn, ['prompt', 'answer', 'status', 'error']) || !text(turn.prompt) || !text(turn.answer) ||
          !text(turn.error) || !['running', 'done', 'error'].includes(turn.status) ||
          ((task.archived || archived.has(task.project)) && turn.status === 'running')) return false
    }
  }
  const bytes = size(data)
  return tasks.has(data.active) && bytes <= maxBytes && bytes
}

// Only the main process can derive the partition. No credential reference, mask
// or renderer-supplied path is used as the durable workspace identity.
function workspaceStorage(db, storage, scope, key) {
  db.exec(`CREATE TABLE IF NOT EXISTS workspace_seed(id INTEGER PRIMARY KEY CHECK(id=1), sealed BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS workspace_snapshots(owner TEXT PRIMARY KEY, sealed BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS workspace_histories(ref TEXT PRIMARY KEY, sealed BLOB NOT NULL)`)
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
  // Only reuse rows verified for this session. A fresh reference binds each
  // revision to the encrypted index, including when a task is edited twice.
  let histories = new Map()
  let index = null
  let total = 0
  function read() {
    const row = db.prepare('SELECT sealed FROM workspace_snapshots WHERE owner=?').get(owner)
    if (!row) return null
    const record = JSON.parse(unseal(row.sealed))
    if (record.owner !== owner || ![1, 2].includes(record.version)) throw Error('CREDENTIAL_UNAVAILABLE')
    const loaded = new Map()
    const metadata = { ...record.data }
    if (record.version === 2) {
      const lookup = db.prepare('SELECT sealed FROM workspace_histories WHERE ref=?')
      record.data.tasks = record.data.tasks.map(({ ref, ...task }) => {
        if (ref === null) return { ...task, turns: [] }
        const row = lookup.get(ref)
        if (!row) throw Error('CREDENTIAL_UNAVAILABLE')
        const history = JSON.parse(unseal(row.sealed))
        if (history.owner !== owner || history.id !== task.id || history.ref !== ref) throw Error('CREDENTIAL_UNAVAILABLE')
        loaded.set(task.id, { ref, serialized: JSON.stringify(history.turns) })
        return { ...task, turns: history.turns }
      })
    }
    const length = workspaceSize(record.data)
    if (!length) throw Error('CREDENTIAL_UNAVAILABLE')
    histories = loaded
    index = record.version === 2 ? metadata : null
    total = length
    return record.data
  }
  function write(data) {
    let length = workspaceSize(data)
    if (!length) throw Error('BAD_REQUEST')
    const next = new Map()
    const inserts = []
    const tasks = data.tasks.map(({ turns, ...task }) => {
      if (task.draft.includes(key)) {
        length += size('') - size(task.draft)
        task.draft = ''
      }
      if (!turns.length) return { ...task, ref: null }
      const serialized = JSON.stringify(turns)
      const previous = histories.get(task.id)
      const ref = previous?.serialized === serialized ? previous.ref : randomUUID()
      if (ref !== previous?.ref) inserts.push([ref, seal(JSON.stringify({ owner, id: task.id, ref, turns }))])
      next.set(task.id, { ref, serialized })
      return { ...task, ref }
    })
    persist({ ...data, tasks }, next, inserts, length)
  }
  function persist(metadata, next, inserts, length) {
    const bytes = seal(JSON.stringify({ version: 2, owner, data: metadata }))
    db.exec('BEGIN IMMEDIATE')
    try {
      const insert = db.prepare('INSERT INTO workspace_histories VALUES(?, ?)')
      for (const args of inserts) insert.run(...args)
      db.prepare('INSERT INTO workspace_snapshots VALUES(?, ?) ON CONFLICT(owner) DO UPDATE SET sealed=excluded.sealed').run(owner, bytes)
      const remove = db.prepare('DELETE FROM workspace_histories WHERE ref=?')
      for (const [id, { ref }] of histories) if (next.get(id)?.ref !== ref) remove.run(ref)
      db.exec('COMMIT')
      histories = next
      index = metadata
      total = length
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  // Only the active draft may change. The validated index and its byte budget
  // advance together after SQLite succeeds, even when the draft contains escapes.
  function writeDraft(taskId, value) {
    if (!text(value)) throw Error('BAD_REQUEST')
    const draft = value.includes(key) ? '' : value
    if (!index) {
      const legacy = read()
      if (!legacy || legacy.active !== taskId) throw Error('BAD_REQUEST')
      return write({ ...legacy, tasks: legacy.tasks.map(t => t.id === taskId ? { ...t, draft } : t) })
    }
    if (taskId !== index.active) throw Error('BAD_REQUEST')
    const task = index.tasks.find(t => t.id === taskId)
    const length = total + size(draft) - size(task.draft)
    if (length > maxBytes) throw Error('BAD_REQUEST')
    const data = { ...index, tasks: index.tasks.map(t => t === task ? { ...t, draft } : t) }
    const bytes = seal(JSON.stringify({ version: 2, owner, data }))
    const result = db.prepare('UPDATE workspace_snapshots SET sealed=? WHERE owner=?').run(bytes, owner)
    if (result.changes !== 1) throw Error('CREDENTIAL_UNAVAILABLE')
    index = data
    total = length
  }
  function writeReply(taskId, patch) {
    const history = histories.get(taskId)
    if (!history || !index || !exact(patch, ['count', 'offset', 'delta', 'status', 'error']) ||
        !text(patch.delta) || !text(patch.error) || !['running', 'done', 'error'].includes(patch.status)) throw Error('BAD_REQUEST')
    const turns = JSON.parse(history.serialized)
    const last = turns.at(-1)
    if (last?.status !== 'running' || patch.count !== turns.length || patch.offset !== last.answer.length ||
        last.answer.length + patch.delta.length > 2097152) throw Error('BAD_REQUEST')
    last.answer += patch.delta
    last.status = patch.status
    last.error = patch.error
    const serialized = JSON.stringify(turns)
    const length = total + Buffer.byteLength(serialized) - Buffer.byteLength(history.serialized)
    if (length > maxBytes) throw Error('BAD_REQUEST')
    const ref = randomUUID()
    const next = new Map(histories).set(taskId, { ref, serialized })
    const tasks = index.tasks.map(t => t.id === taskId ? { ...t, ref } : t)
    const bytes = seal(JSON.stringify({ owner, id: taskId, ref, turns }))
    persist({ ...index, tasks }, next, [[ref, bytes]], length)
  }
  return { read, write, writeDraft, writeReply }
}
module.exports = { workspaceStorage }
