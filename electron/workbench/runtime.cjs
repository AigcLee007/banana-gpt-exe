const { createSimulations } = require('./simulations.cjs')
// Single active self-check. Everything emitted here is fixed, public diagnostic data.
function createRuntime(journal, notify, principal = () => 'local', task) {
  let current = null
  let offline = false
  const examples = createSimulations(journal, publish, principal, task)

  function publish(event) {
    // A closed renderer will recover the committed event through replay.
    if (event) {
      try { notify(event) } catch { /* subscriber disconnected */ }
    }
  }

  function finish(run, kind, payload) {
    if (current !== run) return
    clearTimeout(run.timer)
    run.controller.abort()
    const event = journal.append(run.id, kind, payload)
    current = null
    publish(event)
  }

  function cancel(run) {
    if (!run || run.controller.signal.aborted) return
    try {
      finish(run, 'run.cancelled', { summary: '已停止' })
    } catch (error) {
      current = null
      offline = true
      throw error
    }
  }

  function verify(run) {
    if (current !== run || run.controller.signal.aborted) return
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
    pendingMedia() {
      if (offline) throw Error('offline')
      return journal.assets(principal, task).pendingMedia()
    },
    assets(origin = task) {
      if (offline) throw Error('offline')
      return journal.assets(principal, origin)
    },
    startExample(id, scenario) {
      if (offline) throw Error('offline')
      return examples.start(id, scenario)
    },
    resumeExample(id) {
      if (offline) throw Error('offline')
      examples.resume(id)
    },
    closeExamples: examples.close,
    active: () => current !== null,
    runSignal(id) {
      return current && current.id === id && !current.controller.signal.aborted
        ? current.controller.signal : null
    },
    start(request) {
      if (offline || current) throw new Error('unavailable')
      const started = journal.start({ ...request, profileId: principal() }, {
        threadId: request.threadId, modelId: request.modelId, engine: 'local',
      })
      const run = { id: request.runId, expected: 1, controller: new AbortController() }
      current = run
      run.timer = setTimeout(() => verify(run), 900)
      publish(started)
      return { runId: run.id }
    },
    stop(id) {
      if (current?.id === id) cancel(current)
      else examples.stop(id)
    },
    cancelActive() {
      cancel(current)
    },
    replay(id, after) {
      if (offline) throw new Error('offline')
      return examples.replay(id, after)
    },
  }
}
module.exports = { createRuntime }
