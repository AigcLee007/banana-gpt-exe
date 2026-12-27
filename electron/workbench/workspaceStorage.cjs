const { createHmac, randomBytes, randomUUID } = require('node:crypto')

const exact = (obj, keys) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
  Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj, k))
const id = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value)
const text = value => typeof value === 'string' && value.length <= 2097152
const maxBytes = 16 * 1024 * 1024
const maxFragments = 32
const size = value => Buffer.byteLength(JSON.stringify(value))
function applyReply(last, count, patch) {
  if (!exact(patch, ['count', 'offset', 'delta', 'status', 'error']) ||
      !text(patch.delta) || !text(patch.error) || !['running', 'done', 'error'].includes(patch.status) ||
      last?.status !== 'running' || patch.count !== count || patch.offset !== last.answer.length ||
      last.answer.length + patch.delta.length > 2097152) throw Error('BAD_REQUEST')
  return { ...last, answer: last.answer + patch.delta, status: patch.status, error: patch.error }
}

function cached(ref, turns, fragments = []) {
  return { ref, serialized: JSON.stringify(turns), count: turns.length, last: { ...turns.at(-1) }, fragments }
}

function materialize(history) {
  const turns = JSON.parse(history.serialized)
  turns[turns.length - 1] = history.last
  return turns
}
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
    CREATE TABLE IF NOT EXISTS workspace_histories(ref TEXT PRIMARY KEY, sealed BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS workspace_folders(owner TEXT PRIMARY KEY, sealed BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS workspace_agents(ref TEXT PRIMARY KEY, sealed BLOB NOT NULL)`)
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
    if (record.owner !== owner || ![1, 2, 3].includes(record.version)) throw Error('CREDENTIAL_UNAVAILABLE')
    const loaded = new Map()
    const metadata = { ...record.data }
    if (record.version >= 2) {
      const lookup = db.prepare('SELECT sealed FROM workspace_histories WHERE ref=?')
      function load(ref, taskId) {
        const row = lookup.get(ref)
        if (!row) throw Error('CREDENTIAL_UNAVAILABLE')
        const history = JSON.parse(unseal(row.sealed))
        if (history.owner !== owner || history.id !== taskId || history.ref !== ref) throw Error('CREDENTIAL_UNAVAILABLE')
        return history
      }
      record.data.tasks = record.data.tasks.map(({ ref, fragments = [], ...task }) => {
        if (!Array.isArray(fragments) || fragments.length > maxFragments ||
            (fragments.length && (record.version !== 3 || !ref))) throw Error('CREDENTIAL_UNAVAILABLE')
        if (ref === null) return { ...task, turns: [] }
        const { turns } = load(ref, task.id)
        let parent = ref
        for (const fragment of fragments) {
          const row = load(fragment, task.id)
          if (row.parent !== parent || row.patch?.status !== 'running') throw Error('CREDENTIAL_UNAVAILABLE')
          turns[turns.length - 1] = applyReply(turns.at(-1), turns.length, row.patch)
          parent = fragment
        }
        loaded.set(task.id, cached(ref, turns, fragments))
        return { ...task, turns }
      })
    }
    const length = workspaceSize(record.data)
    if (!length) throw Error('CREDENTIAL_UNAVAILABLE')
    histories = loaded
    index = record.version >= 2 ? metadata : null
    total = length
    // IPC may be interrupted between the main-process checkpoint and the
    // renderer's next save. A partial checkpoint can only extend the same
    // visible prefix, never mark a reply complete or replace a newer draft.
    let restoredSize = length, repaired = false
    for (const task of record.data.tasks) {
      const last = task.turns.at(-1)
      if (!last || last.status === 'done') continue
      const state = checkpoint(task.project, task.id)
      if (!state || state.turn !== task.turns.length) continue
      let next
      if (last.status === 'running' && state.status === 'done' && state.completed && text(state.completed))
        next = { ...last, answer: state.completed, status: 'done', error: '' }
      else if (['running', 'paused'].includes(state.status) && text(state.partial) &&
          state.partial.length > last.answer.length && state.partial.startsWith(last.answer))
        next = { ...last, answer: state.partial }
      if (!next) continue
      const bytes = restoredSize - size(last) + size(next)
      if (bytes > maxBytes) continue
      restoredSize = bytes
      task.turns[task.turns.length - 1] = next
      repaired = true
    }
    if (repaired) write(record.data)
    return record.data
  }
  // Main process only. Keep absolute paths and filesystem identities out of
  // renderer-editable snapshots, exported messages and transient selections.
  function projectFolders() {
    const row = db.prepare('SELECT sealed FROM workspace_folders WHERE owner=?').get(owner)
    if (!row) return new Map()
    const saved = JSON.parse(unseal(row.sealed))
    if (saved.owner !== owner || !Array.isArray(saved.entries) || saved.entries.length > 500)
      throw Error('CREDENTIAL_UNAVAILABLE')
    return new Map(saved.entries)
  }
  function saveProjectFolder(project, binding) {
    if (!id(project)) throw Error('BAD_REQUEST')
    const folders = projectFolders()
    if (binding) folders.set(project, binding)
    else folders.delete(project)
    if (folders.size > 500) throw Error('BAD_REQUEST')
    const plain = JSON.stringify({ owner, entries: [...folders] })
    if (Buffer.byteLength(plain) > maxBytes) throw Error('BAD_REQUEST')
    db.prepare('INSERT OR REPLACE INTO workspace_folders VALUES(?, ?)').run(owner, seal(plain))
  }
  function write(data, newFolder) {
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
      if (previous && serialized === (previous.fragments.length ? JSON.stringify(materialize(previous)) : previous.serialized)) {
        next.set(task.id, previous)
        return { ...task, ref: previous.ref, ...(previous.fragments.length ? { fragments: previous.fragments } : {}) }
      }
      const ref = randomUUID()
      inserts.push([ref, seal(JSON.stringify({ owner, id: task.id, ref, turns }))])
      next.set(task.id, cached(ref, turns))
      return { ...task, ref }
    })
    persist({ ...data, tasks }, next, inserts, length, newFolder)
  }
  function sealIndex(data) {
    const version = data.tasks.some(t => t.fragments?.length) ? 3 : 2
    return seal(JSON.stringify({ version, owner, data }))
  }
  function persist(metadata, next, inserts, length, newFolder) {
    const bytes = sealIndex(metadata)
    db.exec('BEGIN IMMEDIATE')
    try {
      const insert = db.prepare('INSERT INTO workspace_histories VALUES(?, ?)')
      for (const args of inserts) insert.run(...args)
      if (newFolder) saveProjectFolder(newFolder.id, newFolder.binding)
      db.prepare('INSERT INTO workspace_snapshots VALUES(?, ?) ON CONFLICT(owner) DO UPDATE SET sealed=excluded.sealed').run(owner, bytes)
      const remove = db.prepare('DELETE FROM workspace_histories WHERE ref=?')
      for (const [id, { ref, fragments }] of histories) {
        if (next.get(id)?.ref === ref) continue
        remove.run(ref)
        for (const fragment of fragments) remove.run(fragment)
      }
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
    const bytes = sealIndex(data)
    const result = db.prepare('UPDATE workspace_snapshots SET sealed=? WHERE owner=?').run(bytes, owner)
    if (result.changes !== 1) throw Error('CREDENTIAL_UNAVAILABLE')
    index = data
    total = length
  }
  function writeReply(taskId, patch) {
    const history = histories.get(taskId)
    if (!history || !index) throw Error('BAD_REQUEST')
    const last = applyReply(history.last, history.count, patch)
    // Include the boundary code unit so a split surrogate pair is charged as
    // one UTF-8 character instead of two JSON escapes. The prompt is unchanged.
    const tail = history.last.answer.slice(-1)
    const length = total + size(tail + patch.delta) - size(tail) +
      size(last.status) - size(history.last.status) + size(last.error) - size(history.last.error)
    if (length > maxBytes) throw Error('BAD_REQUEST')
    const ref = randomUUID()
    const next = new Map(histories)
    // Keep the base immutable while streaming. Bound replay cost and fold the
    // journal back into a v2-compatible history at completion or checkpoint.
    if (last.status === 'running' && history.fragments.length < maxFragments) {
      const parent = history.fragments.at(-1) ?? history.ref
      const bytes = seal(JSON.stringify({ owner, id: taskId, ref, parent, patch }))
      const fragments = [...history.fragments, ref]
      next.set(taskId, { ...history, last, fragments })
      const tasks = index.tasks.map(t => t.id === taskId ? { ...t, fragments } : t)
      return persist({ ...index, tasks }, next, [[ref, bytes]], length)
    }
    const turns = materialize({ ...history, last })
    next.set(taskId, cached(ref, turns))
    const tasks = index.tasks.map(({ fragments, ...t }) => t.id === taskId ? { ...t, ref } : { ...t, fragments })
    const bytes = seal(JSON.stringify({ owner, id: taskId, ref, turns }))
    persist({ ...index, tasks }, next, [[ref, bytes]], length)
  }
  // Text attachments stay in the encrypted workspace database. No filesystem paths cross IPC.
  function documents(project, task, action) {
    if (!id(project) || !id(task)) throw Error('BAD_REQUEST')
    db.exec(`CREATE TABLE IF NOT EXISTS workspace_documents(
      owner TEXT NOT NULL, project TEXT NOT NULL, ref TEXT PRIMARY KEY, sealed BLOB NOT NULL);
      CREATE INDEX IF NOT EXISTS workspace_documents_scope ON workspace_documents(owner,project)`)
    const scopeId = createHmac('sha256', seed).update(JSON.stringify([owner,project])).digest('hex')
    const rowData = row => {
      if (!row) throw Error('BAD_REQUEST')
      const data = JSON.parse(unseal(row.sealed))
      if (data.scopeId !== scopeId || data.ref !== row.ref) throw Error('CREDENTIAL_UNAVAILABLE')
      const { ref, name, text, created, source } = data
      return { ref, name, text, created, source }
    }
    if (exact(action,['kind']) && action.kind === 'list') {
      return db.prepare('SELECT ref,sealed FROM workspace_documents WHERE owner=? AND project=? ORDER BY rowid DESC')
        .all(owner,scopeId).map(row => {
          const {text,...metadata} = rowData(row)
          return {...metadata, length:text.length}
        })
    }
    if (exact(action,['kind','ref']) && id(action.ref)) {
      const args = [owner,scopeId,action.ref]
      if (action.kind === 'read') return rowData(db.prepare('SELECT ref,sealed FROM workspace_documents WHERE owner=? AND project=? AND ref=?').get(...args))
      if (action.kind === 'remove') return db.prepare('DELETE FROM workspace_documents WHERE owner=? AND project=? AND ref=?').run(...args).changes === 1
    }
    if (!exact(action,['kind','name','text']) || action.kind !== 'add' || typeof action.name !== 'string' ||
      !/^[^\\/:*?"<>|\u0000-\u001f]{1,96}\.(txt|md|csv|json)$/i.test(action.name) || typeof action.text !== 'string' ||
      !action.text.trim() || action.text.includes('\0') || Buffer.byteLength(action.text) > 131072 ||
      [action.name,action.text].some(value => value.includes(key) || /\b(?:sk-[\w-]{8,}|bearer\s+\S+|api[_-]?key\s*[:=])/i.test(value))) throw Error('BAD_REQUEST')
    const ref = randomUUID()
    const bytes = seal(JSON.stringify({scopeId,ref,name:action.name,text:action.text,created:Date.now(),source:task}))
    const inserted = db.prepare(`INSERT INTO workspace_documents SELECT ?,?,?,? WHERE
      (SELECT COUNT(*) FROM workspace_documents WHERE owner=? AND project=?) < 40`).run(owner,scopeId,ref,bytes,owner,scopeId)
    if (!inserted.changes) throw Error('BAD_REQUEST')
    return ref
  }
  function creationDraft(project, task, kind, value) {
    if (!id(project) || !id(task) || !['image','video','plan','canvas'].includes(kind)) throw Error('BAD_REQUEST')
    db.exec('CREATE TABLE IF NOT EXISTS creation_drafts(ref TEXT PRIMARY KEY, sealed BLOB NOT NULL)')
    const ref = createHmac('sha256', seed).update(JSON.stringify([owner,project,task,kind])).digest('hex')
    if (value === undefined) {
      const row = db.prepare('SELECT sealed FROM creation_drafts WHERE ref=?').get(ref)
      if (!row) return null
      const saved = JSON.parse(unseal(row.sealed))
      if (saved.ref !== ref) throw Error('CREDENTIAL_UNAVAILABLE')
      return saved.value
    }
    if (typeof value !== 'string' || Buffer.byteLength(value) > 300000 || value.includes(key) ||
        /\b(?:sk-[\w-]{8,}|bearer\s+\S+|api[_-]?key\b|data:(?:image|video)\/)/i.test(value)) throw Error('BAD_REQUEST')
    if (!value) db.prepare('DELETE FROM creation_drafts WHERE ref=?').run(ref)
    else db.prepare('INSERT OR REPLACE INTO creation_drafts VALUES(?,?)').run(ref, seal(JSON.stringify({ref,value})))
    return null
  }
  // Private to the task runner. A renderer cannot submit arbitrary checkpoint data.
  function taskHistory(task) {
    const history = histories.get(task)
    return history ? materialize({ ...history, last: { ...history.last } }) : []
  }
  const traceSlots = 64
  const agentRef = (project, task, slot) => createHmac('sha256', seed)
    .update(JSON.stringify(['agent', owner, project, task, ...(slot === undefined ? [] : [slot])])).digest('hex')
  const agentLink = (ref, turn, prompt) => createHmac('sha256', seed)
    .update(JSON.stringify([ref, turn, prompt])).digest('hex')

  // Keep the last 64 turns in a per-task ring. These records are for local
  // display only. Never feed an earlier trace to the model as a checkpoint.
  function taskTimeline(project, task) {
    if (!id(project) || !id(task)) throw Error('BAD_REQUEST')
    const history = histories.get(task)
    if (!history || history.count < 2) return []
    const turns = taskHistory(task)
    const ref = agentRef(project, task)
    const find = db.prepare('SELECT sealed FROM workspace_agents WHERE ref=?')
    const earlier = []
    for (let turn = Math.max(1, turns.length - traceSlots + 1); turn < turns.length; turn++) {
      const slot = agentRef(project, task, turn % traceSlots)
      const row = find.get(slot)
      if (!row) continue
      const stored = JSON.parse(unseal(row.sealed))
      if (stored.ref !== slot) throw Error('CREDENTIAL_UNAVAILABLE')
      if (stored.value.turn !== turn || stored.link !== agentLink(ref, turn, turns[turn - 1].prompt)) continue
      const value = stored.value
      if (value.status === 'running') value.status = 'paused'
      if (value.compressed || value.previousModel || value.activity.length || (value.mode !== 'chat' && value.code !== 'read'))
        earlier.push(value)
    }
    return earlier
  }
  function checkpoint(project, task, value, prompt) {
    if (!id(project) || !id(task)) throw Error('BAD_REQUEST')
    const ref = agentRef(project, task)
    const history = histories.get(task)
    const link = history && agentLink(ref, history.count, history.last.prompt)
    if (value === undefined) {
      const row = db.prepare('SELECT sealed FROM workspace_agents WHERE ref=?').get(ref)
      if (!row) return null
      const stored = JSON.parse(unseal(row.sealed))
      if (stored.ref !== ref) throw Error('CREDENTIAL_UNAVAILABLE')
      if (history && stored.link !== link) return null
      return stored.value
    }
    if (!history || history.count !== value.turn || (prompt !== undefined && history.last.prompt !== prompt))
      throw Error('BAD_REQUEST')
    const plain = JSON.stringify({ ref, link, value })
    if (Buffer.byteLength(plain) > 4 * 1024 * 1024 || plain.includes(key)) throw Error('BAD_REQUEST')
    const slot = agentRef(project, task, value.turn % traceSlots)
    const { completed, partial, readRefs, codeRoot, workMemory, ...visible } = value
    const trace = seal(JSON.stringify({ ref: slot, link, value: visible }))
    db.prepare('INSERT OR REPLACE INTO workspace_agents VALUES (?,?), (?,?)').run(ref, seal(plain), slot, trace)
  }
  // Opaque renderer namespace for local media. Never accept it as a main-process grant.
  const mediaPartition = createHmac('sha256', seed).update('local-media:' + owner).digest('hex')
  function codeJournal(project, task, files) {
    if (!id(project) || !id(task) || !files.rootId) throw Error('BAD_REQUEST')
    const ref = createHmac('sha256', seed).update(JSON.stringify(['code', owner, project, task, files.rootId])).digest('hex')
    return require('./checkpoints.cjs').createJournal({ db, ref, seal, unseal, key, files })
  }
  return { read, write, writeDraft, writeReply, mediaPartition, documents, creationDraft, taskHistory, checkpoint, taskTimeline,
    codeJournal, projectFolders, saveProjectFolder }
}
module.exports = { workspaceStorage }
