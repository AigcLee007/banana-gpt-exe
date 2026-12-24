import type { WorkbenchEvent } from './runtime/contracts'

export const scenarios = {
  TOOL_USAGE_UNKNOWN: '用量未知',
  TOOL_BUDGET: '预算耗尽',
  completed: '正常完成',
  failed: '预览失败',
}
export type Scenario = keyof typeof scenarios
export const tools = [
  { toolCallId: 'size', name: '检查画布尺寸' },
  { toolCallId: 'preview', name: '生成构图预览' },
]

export function simulateTools(runId: string, scenario: Scenario, receive: (event: WorkbenchEvent) => void) {
  const events: WorkbenchEvent[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  let state: 'running' | 'paused' | 'ended' = 'running'
  function emit(kind: string, payload: WorkbenchEvent['payload'] = {}) {
    const event = { runId, seq: events.length + 1, kind, payload }
    events.push(event)
    receive(event)
  }
  function finish(kind: string) {
    if (state === 'ended') return
    clearTimeout(timer)
    state = 'ended'
    emit(kind)
  }
  function execute(index: number) {
    const tool = tools[index]
    emit('tool.started', tool)
    timer = setTimeout(() => {
      emit('tool.progress', { ...tool, progress: 50 })
      timer = setTimeout(() => {
        const width = 1920, height = 1080
        const scale = index === 0 ? 1 : scenario === 'failed' ? 0 : 0.25
        if (!scale) {
          emit('tool.failed', { ...tool, result: '预览缩放比例必须大于零。' })
          finish('run.failed')
          return
        }
        emit('tool.completed', { ...tool, result: `${index ? '示例预览' : '示例画布'}为 ${width * scale} × ${height * scale} 像素。` })
        if (index === 1) finish('run.completed')
        else if (scenario === 'TOOL_USAGE_UNKNOWN' || scenario === 'TOOL_BUDGET') {
          state = 'paused'
          emit('run.paused', { code: scenario })
        } else execute(1)
      }, 550)
    }, 550)
  }
  emit('run.started')
  execute(0)
  return {
    replay: (after = 0) => structuredClone(events.slice(after)),
    stop: () => finish('run.cancelled'),
    resume() {
      if (state !== 'paused') return
      state = 'running'
      emit('run.resumed')
      execute(1)
    },
  }
}
