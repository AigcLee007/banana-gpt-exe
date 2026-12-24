// Fixed diagnostics only. No input, network, filesystem tools or model calls.
const examples = new Set(['completed', 'failed', 'TOOL_USAGE_UNKNOWN', 'TOOL_BUDGET'])
function createSimulations(journal, publish, principal) {
  const runs = new Map()
  function append(run, kind, payload = {}) {
    const event = journal.append(run.id, kind, payload)
    if (!event) throw Error('closed')
    publish(event)
  }
  function finish(run, kind, payload) {
    clearTimeout(run.timer)
    runs.delete(run.id)
    append(run, kind, payload)
  }
  function schedule(run, action) {
    run.timer = setTimeout(() => {
      if (!runs.has(run.id)) return
      try {
        if (principal() !== run.owner) return finish(run, 'run.cancelled')
        action()
      } catch {
        try { finish(run, 'run.failed', { code: 'journal_check_failed' }) }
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
          run.paused = true
          append(run, 'run.paused', { code: run.scenario })
        } else execute(run, true)
      })
    })
  }
  return {
    start(id, scenario) {
      if (!examples.has(scenario) || runs.size >= 17 || runs.has(id)) throw Error('unavailable')
      const run = { id, owner: principal(), scenario, paused: false }
      publish(journal.start({ runId: id, profileId: run.owner, projectId: 'virtual',
        threadId: 'diagnostics', modelId: 'tool-example' }, { engine: 'local', scenario }))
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
      if (!run?.paused || run.owner !== principal()) throw Error('unavailable')
      append(run, 'run.resumed')
      run.paused = false
      try { execute(run, true) }
      catch (error) {
        finish(run, 'run.failed', { code: 'journal_check_failed' })
        throw error
      }
    },
    stop(id) {
      const run = runs.get(id)
      if (run && run.owner === principal()) finish(run, 'run.cancelled')
    },
    close() {
      for (const run of runs.values()) {
        try { finish(run, 'run.failed', { code: 'interrupted' }) }
        catch { /* Startup reconciles unfinished records. */ }
      }
    },
  }
}
module.exports = { createSimulations, examples }
