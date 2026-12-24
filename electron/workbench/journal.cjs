const { mkdirSync } = require('node:fs')
const { dirname } = require('node:path')
const { DatabaseSync } = require('node:sqlite')

const terminal = new Set(['run.completed', 'run.cancelled', 'run.failed'])

function initialize(db) {
  const { user_version: version } = db.prepare('PRAGMA user_version').get()
  if (version === 1) return
  if (version !== 0 || db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get()) {
    throw new Error('Unsupported workbench database version')
  }
  db.exec(`
    CREATE TABLE runs(
      run_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, thread_id TEXT NOT NULL,
      profile_id TEXT NOT NULL, model_id TEXT NOT NULL, state TEXT NOT NULL,
      last_seq INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE events(
      run_id TEXT NOT NULL REFERENCES runs(run_id), seq INTEGER NOT NULL,
      kind TEXT NOT NULL, payload_json TEXT NOT NULL, PRIMARY KEY(run_id, seq)
    );
    CREATE TABLE effects(
      run_id TEXT NOT NULL REFERENCES runs(run_id), tool_call_id TEXT NOT NULL,
      state TEXT NOT NULL, result_ref TEXT, PRIMARY KEY(run_id, tool_call_id)
    );
    PRAGMA user_version = 1;
  `)
}

function openJournal(filename) {
  mkdirSync(dirname(filename), { recursive: true })
  const db = new DatabaseSync(filename)

  // Synchronous main-process calls serialize all writes. Never publish before COMMIT.
  function write(operation) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = operation()
      db.exec('COMMIT')
      return result
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK')
      throw error
    }
  }

  try {
    const assets = write(() => {
      initialize(db)
      return require('./media/assets.cjs').createAssetIndex(db, write, filename)
    })
    const createRun = db.prepare(`INSERT INTO runs
      (run_id, project_id, thread_id, profile_id, model_id, state)
      VALUES (?, ?, ?, ?, ?, 'run.started')`)
    const readRun = db.prepare('SELECT state, last_seq FROM runs WHERE run_id = ?')
    const advance = db.prepare('UPDATE runs SET state = ?, last_seq = ? WHERE run_id = ?')
    const insert = db.prepare('INSERT INTO events (run_id, seq, kind, payload_json) VALUES (?, ?, ?, ?)')
    const history = db.prepare(`SELECT seq, kind, payload_json FROM events JOIN runs USING(run_id)
      WHERE run_id = ? AND seq > ? AND (? IS NULL OR profile_id = ?)
      AND (? IS NULL OR model_id != 'tool-example' OR (project_id = ? AND thread_id = ?))
      ORDER BY seq`)
    const unfinished = db.prepare("SELECT run_id FROM runs WHERE state IN ('run.started', 'run.paused')")

    function record(runId, kind, payload) {
      const run = readRun.get(runId)
      if (!run) throw new Error('Unknown workbench run')
      if (terminal.has(run.state)) return null
      const seq = run.last_seq + 1
      const state = kind === 'run.resumed' ? 'run.started' :
        terminal.has(kind) || kind === 'run.paused' ? kind : run.state
      advance.run(state, seq, runId)
      insert.run(runId, seq, kind, JSON.stringify(payload))
      return { runId, seq, kind, payload }
    }

    function begin({ runId, projectId, threadId, profileId, modelId }, payload) {
      createRun.run(runId, projectId, threadId, profileId, modelId)
      return record(runId, 'run.started', payload)
    }

    return {
      assets,
      start(request, payload) {
        return write(() => begin(request, payload))
      },
      replacePaused(id, request, payload) {
        return write(() => {
          if (readRun.get(id)?.state !== 'run.paused') throw Error('unavailable')
          return [record(id, 'run.cancelled', {}), begin(request, payload)]
        })
      },
      append(runId, kind, payload) {
        return write(() => record(runId, kind, payload))
      },
      replay(runId, afterSeq = 0, owner = null, task = null) {
        const project = task?.projectId ?? null
        return history.all(runId, afterSeq, owner, owner, project, project, task?.threadId ?? null).map(({ seq, kind, payload_json }) => ({
          runId, seq, kind, payload: JSON.parse(payload_json),
        }))
      },
      interrupt() {
        return write(() => unfinished.all().map(({ run_id }) =>
          record(run_id, 'run.failed', { code: 'interrupted' })))
      },
      close() {
        if (db.isOpen) db.close()
      },
    }
  } catch (error) {
    db.close()
    throw error
  }
}

module.exports = { openJournal }
