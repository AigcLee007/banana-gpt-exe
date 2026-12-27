const { createHmac, randomUUID } = require('node:crypto')
const { patch } = require('./tools/git.cjs')

function canUndo(point, runId, currentVersion) {
  return Boolean(runId && point?.runId === runId && point.afterVersion && point.afterVersion === currentVersion)
}

// The directory capability belongs to the current window. The persisted
// namespace is stable across a new selection of that same physical directory.
function createJournal({ db, ref, seal, unseal, key, files, maxBytes = 64 * 1024 * 1024 }) {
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
  const used = () => db.prepare('SELECT COALESCE(SUM(length(sealed)),0) AS bytes FROM workspace_code WHERE ref=?').get(ref).bytes
  function begin(runId, callId, action, executionId = runId) {
    files.verify()
    if (!runId || !callId) throw Error('BAD_REQUEST')
    const id = randomUUID(), token = createHmac('sha256', ref).update(JSON.stringify([executionId, callId])).digest('hex')
    const item = { ref, id, runId, revision: 1, at: Date.now(), status: 'unknown', ...action }
    const bytes = encode(item)
    // Reserve room for the verified version or the bounded command output
    // (including JSON escaping) before touching a project.
    const needed = bytes.length + (action.kind === 'command' ? 320 * 1024 : 2048)
    const saved = db.prepare(`INSERT OR IGNORE INTO workspace_code SELECT ?,?,?,1,? WHERE
      (SELECT COALESCE(SUM(length(sealed)),0) FROM workspace_code WHERE ref=?) + ? <= ?`)
      .run(ref, id, token, bytes, ref, needed, maxBytes)
    if (!saved.changes && used() + needed > maxBytes) throw Error('CODE_HISTORY_LIMIT')
    if (saved.changes !== 1) throw Error('CHECKPOINT_FAILED')
    return item
  }
  function update(item, changes) {
    const next = { ...item, ...changes, revision: item.revision + 1 }
    const bytes = encode(next)
    const saved = db.prepare(`UPDATE workspace_code SET sealed=?,revision=? WHERE ref=? AND id=? AND revision=?
      AND (? <= length(sealed) OR (SELECT SUM(length(sealed)) FROM workspace_code WHERE ref=?) - length(sealed) + ? <= ?)`)
      .run(bytes, next.revision, ref, item.id, item.revision, bytes.length, ref, bytes.length, maxBytes)
    if (saved.changes !== 1) throw Error('CHECKPOINT_FAILED')
    return next
  }
  function recent() {
    const rows = db.prepare('SELECT * FROM workspace_code WHERE ref=? ORDER BY rowid DESC').iterate(ref)
    const history = []
    for (const row of rows) {
      const item = unpack(row)
      if (item.kind !== 'folded') history.push(item)
      if (history.length === 129) break
    }
    return history
  }
  const pathKey = path => process.platform === 'win32' ? path.toLowerCase() : path
  // New provider call IDs and fresh read versions must not turn an interrupted
  // insert into a second insert. Keep the intent even when undo bodies fold.
  function intent({ path, find, replace }) {
    const normalize = s => s.replace(/\r\n?/g, '\n')
    return createHmac('sha256', ref).update(JSON.stringify([pathKey(path), normalize(find), normalize(replace)])).digest('hex')
  }
  function commandKey({ hostAction, cwd, port, program, args }) {
    return JSON.stringify([hostAction, pathKey(cwd === '.' ? '' : cwd || ''), port ?? 0, program, args])
  }
  function outcome(item) {
    if (item.status !== 'done' || item.cancelled || item.timedOut || !Number.isInteger(item.exitCode)) return 'unknown'
    return item.exitCode === 0 ? 'succeeded' : 'failed'
  }
  function recovery(groupId, fresh = false) {
    const latest = new Map(), intents = new Set(), commands = []
    const priorCommands = new Map()
    let laterEdit = false
    // The review page is capped. Recovery must include edits older than that page.
    const rows = fresh ? [] : db.prepare('SELECT * FROM workspace_code WHERE ref=? ORDER BY rowid DESC').iterate(ref)
    for (const row of rows) {
      const item = unpack(row)
      if ((item.groupId ?? item.runId) !== groupId || item.local || item.status === 'skipped') continue
      if (item.kind === 'command') {
        const status = outcome(item)
        if (commands.length < 6) commands.push({ program: item.program, action: item.hostAction, exitCode: item.exitCode, status })
        if (['run', 'input'].includes(item.hostAction) && !priorCommands.has(commandKey(item))) {
          priorCommands.set(commandKey(item), { status, laterEdit, exitCode: item.exitCode, at: item.at })
        }
        continue
      }
      laterEdit = true
      if (item.intent) intents.add(item.intent)
      if (item.kind !== 'edit' || latest.has(pathKey(item.path))) continue
      latest.set(pathKey(item.path), { path: item.path, status: item.status, version: item.afterVersion,
        expected: createHmac('sha256', ref).update(item.after).digest('hex') })
    }
    async function inspect(file) {
      if (file.status === 'undone') return 'undone'
      try {
        let page = await files.read(file.path)
        if (file.status === 'ready') return page.version === file.version ? 'verified' : 'changed'
        // A crash may occur after atomic replacement but before its receipt.
        const hash = createHmac('sha256', ref), version = page.version
        while (true) {
          if (page.version !== version) return 'changed'
          hash.update(page.text)
          if (page.next == null) break
          page = await files.read(file.path, page.next)
        }
        return hash.digest('hex') === file.expected ? 'matchesUnconfirmed' : 'unknown'
      } catch { files.verify(); return 'unavailable' }
    }
    return {
      recorded(command, result) {
        if (!['run', 'input'].includes(command.hostAction)) return
        const key = commandKey(command)
        const status = outcome({ ...result, status: 'done' })
        // Keep normal interactive commands and deliberate test loops usable.
        if (command.hostAction === 'input' && !priorCommands.has(key)) return
        if (status !== 'unknown' && !priorCommands.has(key) &&
            !(command.program === 'git' && command.args[0] === 'commit')) return
        priorCommands.set(key, { status, at: Date.now(), exitCode: result.exitCode, laterEdit: false })
      },
      command(command) {
        const prior = priorCommands.get(commandKey(command))
        if (!prior) return
        // A historical exit code never establishes the current state of the checkout.
        // Allow a fresh build/test after an edit, but never silently retry an uncertain write.
        const { program, args } = command
        const check = (program === 'git' && ['status', 'diff', 'log', 'show'].includes(args[0])) ||
          (program === 'node' && ['--version', '--check'].includes(args[0]))
        if (check) return
        const rebuild = (program === 'node' && args[0] === '--test') ||
          (['npm', 'pnpm', 'yarn'].includes(program) && ['build', 'test', 'lint', 'typecheck'].includes(args[args[0] === 'run' ? 1 : 0]))
        if (rebuild && prior.status !== 'unknown' && (laterEdit || prior.laterEdit)) return
        return { ...prior, skip: prior.status === 'succeeded' && command.hostAction === 'run' }
      },
      async summary(signal) {
        const edits = []
        for (const file of latest.values()) {
          signal.throwIfAborted()
          edits.push({ path: file.path, status: await inspect(file) })
          if (edits.length === 24) break
        }
        return { edits, more: latest.size - edits.length, commands }
      },
      async guard(args) {
        const file = latest.get(pathKey(args.path))
        if (!file) return {}
        const status = await inspect(file)
        if (!intents.has(intent(args))) return { confirm: status !== 'verified' }
        if (status !== 'verified' && status !== 'matchesUnconfirmed') throw Error('CODE_REPLAY_CONFLICT')
        return { skip: true, status }
      },
      updated(args, version) {
        laterEdit = true
        intents.add(intent(args))
        latest.set(pathKey(args.path), { path: args.path, version, status: 'ready' })
      },
    }
  }
  async function apply(runId, callId, proposal, groupId = runId, check = () => {}, local = false, args) {
    // Fold edits only across an exact version chain. An intervening manual
    // change starts a new undo point and is never folded into our own patch.
    const previous = recent().find(item => item.kind === 'edit' && item.path === proposal.path)
    const chained = previous?.status === 'ready' && canUndo(previous, groupId, proposal.version)
    // The edit belongs to the first run in this turn, but tool-call IDs
    // and approvals are unique to the current (possibly resumed) execution.
    const item = begin(groupId, callId, { kind: 'edit', ...proposal, ...(args && { intent: intent(args) }), ...(local && { local }),
      ...(chained ? { before: previous.before, version: previous.version } : {}) }, runId)
    let afterVersion
    try { afterVersion = await files.apply(proposal, check) }
    catch (error) {
      // A provably unlaunched edit needs only its replay token. Preserve the
      // previous valid checkpoint, including when this was a chained edit.
      if (error.beforeWrite) update(item, { kind: 'folded', status: 'skipped', before: undefined, after: undefined })
      throw error
    }
    if (!chained) update(item, { status: 'ready', afterVersion })
    else {
      // Only compact the superseded body once its successor can restore the
      // original. Keep both replay tokens, even after many resumed edits.
      db.exec('SAVEPOINT fold_edit')
      try {
        update(previous, { kind: 'folded', status: 'folded', before: undefined, after: undefined })
        update(item, { status: 'ready', afterVersion })
        db.exec('RELEASE fold_edit')
      } catch (error) {
        db.exec('ROLLBACK TO fold_edit; RELEASE fold_edit')
        throw error
      }
    }
    return afterVersion
  }
  function beginCommand(runId, callId, { program, args, files, skipped, local, hostAction, port, cwd }, groupId = runId) {
    return begin(runId, callId, { kind: 'command', groupId, program, args, ...(hostAction ? { hostAction, port, cwd } : { files, skipped }), ...(local && { local }) }).id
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
  function diff(id) {
    files.verify()
    const item = get(id)
    if (item.kind !== 'edit') throw Error('BAD_REQUEST')
    return patch(item.before, item.after)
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
        const { ref, revision, groupId, ...command } = item
        if (commands.length < 16) commands.push(command)
        else truncated = true
        continue
      }
      const preview = patch(item.before, item.after)
      if (bytes + preview.diff.length > 512 * 1024) {
        preview.diff = ''
        preview.deferred = true
      } else bytes += preview.diff.length
      changes.push({ ...preview, id, runId, path, at, created: item.version === 'new', ...(item.local && { local: true }),
        status: status === 'ready' && !await matches(item) ? 'conflict' : status })
    }
    files.verify()
    return { changes, commands, truncated, spaceLow: used() > maxBytes * 0.85 }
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
        await files.restore(item, check)
        update(pending, { status: 'undone' })
        results.push({ id, path, status: 'undone' })
      } catch (error) {
        let status = 'unknown'
        if (error.beforeWrite) {
          try {
            update(pending, { status: 'ready' })
            status = error.message === 'CODE_WRITE_CONFLICT' ? 'conflict' :
              error.message === 'CODE_WRITE_DISABLED' ? 'unavailable' : 'skipped'
          } catch { /* The claim is still uncertain. Keep it non-replayable. */ }
        }
        results.push({ id, path, status })
      }
    }
    return results
  }
  return { apply, recovery, review, diff, inspectUndo, undo, beginCommand, finishCommand }
}

module.exports = { canUndo, createJournal }
