const { createHmac, randomUUID } = require('node:crypto')
const { patch } = require('./tools/git.cjs')

function canUndo(point, runId, currentVersion) {
  return Boolean(runId && point?.runId === runId && point.afterVersion && point.afterVersion === currentVersion)
}

// The directory capability belongs to the current window. The persisted
// namespace is stable across a new selection of that same physical directory.
function createJournal({ db, ref, seal, unseal, key, files }) {
  db.exec(`CREATE TABLE IF NOT EXISTS workspace_code(
    ref TEXT NOT NULL, id TEXT PRIMARY KEY, token TEXT UNIQUE NOT NULL, revision INTEGER NOT NULL, sealed BLOB NOT NULL
  ); CREATE INDEX IF NOT EXISTS workspace_code_ref ON workspace_code(ref)`)
  function encode(item) {
    const text = JSON.stringify(item)
    if (text.includes(key) || Buffer.byteLength(text) > 3 * 1024 * 1024) throw Error('CHECKPOINT_FAILED')
    return seal(text)
  }
  function unpack(row) {
    if (!row) throw Error('BAD_REQUEST')
    const item = JSON.parse(unseal(row.sealed))
    if (item.ref !== ref || item.id !== row.id || item.revision !== row.revision) throw Error('CHECKPOINT_FAILED')
    return item
  }
  const get = id => unpack(db.prepare('SELECT * FROM workspace_code WHERE ref=? AND id=?').get(ref, id))
  function begin(runId, callId, action, executionId = runId) {
    files.verify()
    if (!runId || !callId) throw Error('BAD_REQUEST')
    const id = randomUUID(), token = createHmac('sha256', ref).update(JSON.stringify([executionId, callId])).digest('hex')
    const item = { ref, id, runId, revision: 1, at: Date.now(), status: 'unknown', ...action }
    const bytes = encode(item)
    const saved = db.prepare(`INSERT OR IGNORE INTO workspace_code SELECT ?,?,?,1,? WHERE
      (SELECT COALESCE(SUM(length(sealed)),0) FROM workspace_code WHERE ref=?) + ? <= 67108864`)
      .run(ref, id, token, bytes, ref, bytes.length)
    if (saved.changes !== 1) throw Error('CHECKPOINT_FAILED')
    return item
  }
  function update(item, changes) {
    const next = { ...item, ...changes, revision: item.revision + 1 }
    const saved = db.prepare('UPDATE workspace_code SET sealed=?,revision=? WHERE ref=? AND id=? AND revision=?')
      .run(encode(next), next.revision, ref, item.id, item.revision)
    if (saved.changes !== 1) throw Error('CHECKPOINT_FAILED')
    return next
  }
  function recent() {
    return db.prepare('SELECT * FROM workspace_code WHERE ref=? ORDER BY rowid DESC LIMIT 129').all(ref).map(unpack)
  }
  async function apply(runId, callId, proposal, groupId = runId) {
    // Fold edits only across an exact version chain. An intervening manual
    // change starts a new undo point and is never folded into our own patch.
    const previous = recent().find(item => item.kind === 'edit' && item.path === proposal.path)
    const chained = previous?.status === 'ready' && canUndo(previous, groupId, proposal.version)
    // The edit belongs to the first run in this turn, but tool-call IDs
    // and approvals are unique to the current (possibly resumed) execution.
    const item = begin(groupId, callId, { kind: 'edit', ...proposal }, runId)
    const afterVersion = await files.apply(proposal)
    update(item, { status: 'ready', afterVersion, ...(chained ? {
      before: previous.before, version: previous.version, replaces: previous.id,
    } : {}) })
    return afterVersion
  }
  function beginCommand(runId, callId, { program, args, files, skipped }) {
    return begin(runId, callId, { kind: 'command', program, args, files, skipped }).id
  }
  function finishCommand(id, result) {
    const item = get(id)
    if (item.kind !== 'command' || item.status !== 'unknown') throw Error('BAD_REQUEST')
    const { exitCode, stdout, stderr, cancelled, timedOut, truncated, durationMs, tests, incomplete, summary } = result
    update(item, { status: 'done', exitCode, stdout, stderr, cancelled, timedOut, truncated, durationMs, tests, incomplete, summary })
  }
  async function matches(item) {
    try { return canUndo(item, item.runId, (await files.read(item.path)).version) }
    catch { return false }
  }
  async function review() {
    files.verify()
    const history = recent()
    const replaced = new Set(history.map(item => item.replaces))
    const changes = [], commands = []
    let bytes = 0, truncated = history.length > 128
    for (const item of history.slice(0, 128)) {
      if (replaced.has(item.id)) continue
      const { id, runId, path, at, status } = item
      if (item.kind === 'command') {
        const { ref, revision, ...command } = item
        if (commands.length < 16) commands.push(command)
        else truncated = true
        continue
      }
      const preview = patch(item.before, item.after)
      if ((bytes += preview.diff.length) > 512 * 1024) { truncated = true; break }
      changes.push({ ...preview, id, runId, path, at, created: item.version === 'new',
        status: status === 'ready' && !await matches(item) ? 'conflict' : status })
    }
    files.verify()
    return { changes, commands, truncated }
  }
  function targets(runId, ids) {
    if (!ids.length || ids.length > 32 || new Set(ids).size !== ids.length) throw Error('BAD_REQUEST')
    const items = ids.map(get)
    if (items.some(item => item.kind !== 'edit' || item.runId !== runId || item.status !== 'ready')) throw Error('BAD_REQUEST')
    return items
  }
  async function inspectUndo(runId, ids) {
    files.verify()
    const rows = []
    for (const item of targets(runId, ids)) {
      rows.push({ id: item.id, path: item.path, created: item.version === 'new',
        status: await matches(item) ? 'ready' : 'conflict' })
    }
    return rows
  }
  async function undo(runId, ids, check = () => {}) {
    const items = targets(runId, ids)
    const results = []
    for (const [index, item] of items.entries()) {
      const { id, path } = item
      let pending
      try {
        check()
        const matchesNow = await matches(item)
        check()
        if (!matchesNow) { results.push({ id, path, status: 'conflict' }); continue }
        // Claim once before dispatch. Leave an interrupted restore unknown.
        pending = update(item, { status: 'unknown' })
      } catch {
        for (const { id, path } of items.slice(index)) results.push({ id, path, status: 'skipped' })
        break
      }
      try {
        await files.restore(item)
        update(pending, { status: 'undone' })
        results.push({ id, path, status: 'undone' })
      } catch { results.push({ id, path, status: 'unknown' }) }
    }
    return results
  }
  return { apply, review, inspectUndo, undo, beginCommand, finishCommand }
}

module.exports = { canUndo, createJournal }
