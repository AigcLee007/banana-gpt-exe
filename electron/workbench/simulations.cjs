// Fixed diagnostics only. No input, network, filesystem tools or model calls.
const examples = new Set(['completed', 'failed', 'TOOL_USAGE_UNKNOWN', 'TOOL_BUDGET'])
function createSimulations(journal, publish, principal, task = () => undefined) {
  const runs = new Map()
  const scope = () => task() ?? { projectId: 'virtual', threadId: 'diagnostics' }
  function owns(run, current) {
    return run.owner === principal() && run.projectId === current.projectId && run.threadId === current.threadId
  }
  function append(run, kind, payload = {}) {
    const event = journal.append(run.id, kind, payload)
    if (!event) throw Error('closed')
    publish(event)
  }
  function finish(run, kind, payload = {}, visible = true) {
    clearTimeout(run.timer)
    run.paused = false
    // Keep an unwritten terminal reachable for explicit stop or shutdown.
    run.uncommitted = true
    const event = journal.append(run.id, kind, payload)
    runs.delete(run.id)
    if (event && visible) publish(event)
  }
  function schedule(run, action) {
    run.timer = setTimeout(() => {
      if (!runs.has(run.id)) return
      let visible = false
      try {
        visible = owns(run, scope())
        if (run.signal?.aborted || !visible) return finish(run, 'run.cancelled', {}, visible)
        action()
      } catch {
        try { finish(run, 'run.failed', { code: 'journal_check_failed' }, visible) }
        catch { /* Startup reconciles unfinished records. */ }
      }
    }, 550)
  }
  function execute(run, preview) {
    const tool = preview ? { toolCallId: 'preview', name: '生成构图预览' } : { toolCallId: 'size', name: '检查画布尺寸' }
    append(run, 'tool.started', tool)
    schedule(run, () => {
      append(run, 'tool.progress', { ...tool, progress: 50 })
      schedule(run, () => {
        if (preview && run.scenario === 'failed') {
          append(run, 'tool.failed', { ...tool, result: '预览缩放比例必须大于零。' })
          return finish(run, 'run.failed', { code: 'invalid_scale' })
        }
        append(run, 'tool.completed', { ...tool,
          result: preview ? '示例预览为 480 × 270 像素。' : '示例画布为 1920 × 1080 像素。' })
        if (preview) return finish(run, 'run.completed')
        if (run.scenario.startsWith('TOOL_')) {
          append(run, 'run.paused', { code: run.scenario })
          run.paused = true
        } else execute(run, true)
      })
    })
  }
  return {
    replay(id, after) {
      if (runs.get(id)?.uncommitted) throw Error('unavailable')
      return journal.replay(id, after, principal(), scope())
    },
    start(id, scenario) {
      if (!examples.has(scenario) || runs.has(id)) throw Error('unavailable')
      const run = { id, owner: principal(), ...scope(), scenario, paused: false }
      const request = { runId: id, profileId: run.owner, projectId: run.projectId,
        threadId: run.threadId, modelId: 'tool-example' }
      const payload = { engine: 'local', scenario }
      if (runs.size >= 17) {
        const oldest = [...runs.values()].find(item => item.paused && item.owner === run.owner)
        if (!oldest) throw Error('unavailable')
        const visible = owns(oldest, run)
        const [cancelled, started] = journal.replacePaused(oldest.id, request, payload)
        runs.delete(oldest.id)
        if (visible) publish(cancelled)
        publish(started)
      } else publish(journal.start(request, payload))
      runs.set(id, run)
      try { execute(run, false) }
      catch (error) {
        finish(run, 'run.failed', { code: 'journal_check_failed' })
        throw error
      }
      return { runId: id }
    },
    resume(id) {
      const run = runs.get(id)
      const current = scope()
      if (!run?.paused || !owns(run, current)) throw Error('unavailable')
      append(run, 'run.resumed')
      run.signal = current.signal
      run.paused = false
      try { execute(run, true) }
      catch (error) {
        finish(run, 'run.failed', { code: 'journal_check_failed' })
        throw error
      }
    },
    stop(id) {
      const run = runs.get(id)
      if (run && owns(run, scope())) finish(run, 'run.cancelled')
    },
    close() {
      for (const run of runs.values()) {
        try { finish(run, 'run.failed', { code: 'interrupted' }, false) }
        catch { /* Startup reconciles unfinished records. */ }
      }
    },
  }
}
module.exports = { createSimulations, examples }
