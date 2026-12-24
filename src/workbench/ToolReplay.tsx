import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from './Icon'
import { scenarios, tools, type Scenario } from './toolSimulation'
import type { toolSessions } from './toolSessions'
import type { ToolView } from './toolTimeline'

const labels = { completed: '已完成', cancelled: '已停止', failed: '失败', running: '进行中' }
const messages = {
  cancelled: '回放已停止',
  running: '正在回放…',
  completed: '回放完成 · 已生成预览。',
  failed: '回放失败 · 预览参数无效。',
}

export function useReplay(open: ReturnType<typeof toolSessions>, task: string) {
  const owner = useMemo(() => ({ open, task }), [open, task])
  const [record, setRecord] = useState<{ owner: typeof owner; scenario: Scenario; view?: ToolView }>()
  const { scenario, view } = record?.owner === owner ? record : { scenario: 'TOOL_USAGE_UNKNOWN' as const, view: undefined }
  const session = useRef<ReturnType<typeof open> | null>(null)
  const results = useRef(new Map<string, HTMLDetailsElement>())
  useEffect(() => {
    let live = true
    const current = owner.open(owner.task, (scenario, view) => {
      if (live) setRecord({ owner, scenario, view })
    })
    session.current = current
    return () => { live = false; current.close() }
  }, [owner])
  return {
    view, scenario, results,
    locate(id: string) {
      const target = results.current.get(id)
      if (!target) return
      requestAnimationFrame(() => {
        if (!target.isConnected || results.current.get(id) !== target) return
        target.open = true
        target.querySelector('summary')?.focus()
        target.scrollIntoView({ block: 'nearest' })
      })
    },
    select(next: Scenario) { session.current?.reset(); setRecord({ owner, scenario: next }) },
    start() { setRecord({ owner, scenario }); session.current?.start(scenario) },
    resume() { session.current?.resume() },
    stop() { session.current?.stop() },
  }
}

export function ToolActivity({ view, locate }: { view: ToolView; locate: (id: string) => void }) {
  return <section className="ats-activity" aria-label="本任务工具记录">
    <h3><Icon name="term" />离线模拟 · {view.status === 'paused' ? '已暂停' : labels[view.status]}</h3>
    {view.calls.map(call => <details key={call.id}>
      <summary>{call.name}<span>{call.status === 'running' ? `${call.progress}%` : labels[call.status]}</span></summary>
      <p>{call.result ?? (call.status === 'running' ? '正在处理示例数据…' : '未返回结果')}</p>
      {call.result && <button onClick={() => locate(call.id)}>在终端查看</button>}
    </details>)}
  </section>
}

export function ToolReplay({ scenario, view, select, start, stop, resume, results }: ReturnType<typeof useReplay>) {
  const running = view?.status === 'running'
  const paused = view?.status === 'paused'
  return (
    <section className="ats-replay" aria-label="工具回放">
      <h2>工具回放 <span>离线模拟</span></h2>
      <p>仅使用示例数据，不调用工具，不产生费用。</p>
      <div className="ats-replay-controls">
        <select aria-label="模拟情景" disabled={running} value={scenario} onChange={event => select(event.target.value as Scenario)}>
          {Object.entries(scenarios).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
        </select>
        <button onClick={running ? stop : start}>
          {!running && <Icon name={view ? 'refresh' : 'play'} />}
          {running ? '停止回放' : view ? '重新回放' : '开始回放'}
        </button>
      </div>
      {view && <ol>
        {tools.map(({ toolCallId, name }) => {
          const call = view.calls.find(item => item.id === toolCallId)
          return <li key={toolCallId} data-status={call?.status}>
            {call?.result ? <details ref={element => {
              if (element) results.current.set(toolCallId, element)
              else results.current.delete(toolCallId)
            }}>
              <summary>{name}</summary>
              <p>{call.result}</p>
            </details> : name}
            <span>{!call ? '未启动' : call.status === 'running' ? `进行中 ${call.progress}%` : labels[call.status]}</span>
          </li>
        })}
      </ol>}
      <p role="status">{view && (view.status === 'paused'
        ? view.reason === 'TOOL_BUDGET' ? '已暂停 · 已用完 2,000 个示例令牌。' : '已暂停 · 本轮缺少用量数据。'
        : view.reason === 'interrupted' ? '上次回放已中断，未自动重新执行。'
        : view.reason === 'unavailable' || view.reason === 'journal_check_failed' ? '无法读取回放记录，请重新回放。'
        : messages[view.status])}</p>
      {paused && <div className="ats-replay-controls">
        <button onClick={stop}>停止回放</button>
        <button onClick={resume}><Icon name="play" />继续模拟</button>
      </div>}
    </section>
  )
}
