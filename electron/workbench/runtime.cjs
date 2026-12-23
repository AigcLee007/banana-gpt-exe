// Single active self-check. Everything emitted here is fixed, public diagnostic data.
function createRuntime(journal, notify, principal = () => 'local') {
  let current = null
  let offline = false

  function publish(event) {
    // A closed renderer will recover the committed event through replay.
    if (event) {
      try { notify(event) } catch { /* subscriber disconnected */ }
    }
  }

  function finish(run, kind, payload) {
    if (current !== run) return
    const event = journal.append(run.id, kind, payload)
    clearTimeout(run.timer)
    current = null
    publish(event)
  }

  function verify(run) {
    if (current !== run) return
    try {
      const events = journal.replay(run.id, 0)
      if (events.length !== run.expected || events.some((e, i) => e.runId !== run.id || e.seq !== i + 1)) {
        throw new Error('inconsistent replay')
      }
      if (run.expected === 1) {
        publish(journal.append(run.id, 'text.delta', { text: '已从本机任务日志读回启动记录。' }))
        run.expected++
        run.timer = setTimeout(() => verify(run), 900)
      } else {
        finish(run, 'run.completed', { summary: '自检完成' })
      }
    } catch {
      try { finish(run, 'run.failed', { code: 'journal_check_failed' }) }
      catch {
        // No invented terminal event. Block new work until startup reconciles the journal.
        current = null
        offline = true
      }
    }
  }

  return {
    active: () => current !== null,
    start(request) {
      if (offline || current) throw new Error('unavailable')
      const started = journal.start({ ...request, profileId: principal() }, {
        threadId: request.threadId, modelId: request.modelId, engine: 'local',
      })
      const run = { id: request.runId, expected: 1 }
      current = run
      run.timer = setTimeout(() => verify(run), 900)
      publish(started)
      return { runId: run.id }
    },
    stop(id) {
      if (current?.id === id) finish(current, 'run.cancelled', { summary: '已停止' })
    },
    cancelActive() {
      if (current) finish(current, 'run.cancelled', { summary: '已停止' })
    },
    replay(id, after) {
      if (offline) throw new Error('offline')
      return journal.replay(id, after, principal())
    },
  }
}
module.exports = { createRuntime }
