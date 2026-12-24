import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync, writeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { workspaceStorage } from '../../electron/workbench/workspaceStorage.cjs'

// Reversible fixture encoding only. The Electron suite covers safeStorage.
const fixture = {
  encryptString: value => Buffer.from(value, 'utf16le'),
  decryptString: bytes => Buffer.from(bytes).toString('utf16le'),
}
const open = db => workspaceStorage(db, fixture, { origin: 'offline', profileId: 'test' }, 'fixture-key')
const append = (store, offset) => store.writeReply('t', {
  count: 1, offset, delta: '字', status: 'running', error: '',
})

if (process.argv[2] === '--checkpoint-child') {
  writeFileSync('test.sqlite', '', { flag: 'wx' })
  const db = new DatabaseSync('test.sqlite')
  const store = open(db)
  store.write({ active: 't', projects: [{ id: 'p', name: 'test' }], tasks: [{
    id: 't', project: 'p', draft: '草稿', turns: [{ prompt: 'test', answer: '', status: 'running', error: '' }],
  }] })
  for (let i = 0; i < 32; i++) append(store, i)
  // Force dirty pages out before COMMIT, after replacing the snapshot.
  db.exec('PRAGMA cache_size=1')
  db.function('interrupt_checkpoint', () => {
    writeSync(1, 'deleting old history')
    process.kill(process.pid, 'SIGKILL')
  })
  db.exec(`CREATE TEMP TRIGGER interrupt AFTER DELETE ON workspace_histories
    BEGIN SELECT interrupt_checkpoint(); END`)
  append(store, 32)
} else {
  test('an interrupted checkpoint rolls back to 32 fragments and can compact again', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'workbench-checkpoint-'))
    try {
      const child = spawnSync(process.execPath, [import.meta.filename, '--checkpoint-child'], {
        cwd, encoding: 'utf8', windowsHide: true, timeout: 15000,
      })
      assert.ifError(child.error)
      assert.equal(child.stdout, 'deleting old history', child.stderr)
      assert.notEqual(child.status, 0)
      const db = new DatabaseSync(join(cwd, 'test.sqlite'))
      try {
        assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
        const count = () => db.prepare('SELECT count(*) AS n FROM workspace_histories').get().n
        const version = () => JSON.parse(fixture.decryptString(db.prepare('SELECT sealed FROM workspace_snapshots').get().sealed)).version
        const store = open(db)
        const [task] = store.read().tasks
        assert.equal(task.draft, '草稿')
        assert.equal(task.turns[0].answer, '字'.repeat(32))
        assert.equal(version(), 3)
        assert.equal(count(), 33)
        append(store, 32)
        assert.equal(version(), 2)
        assert.equal(count(), 1)
        assert.equal(open(db).read().tasks[0].turns[0].answer, '字'.repeat(33))
      } finally { db.close() }
    } finally { rmSync(cwd, { recursive: true, force: true, maxRetries: 3 }) }
  })
}
