import { useEffect, useState } from 'react'
import { Icon } from './Icon'

const scenarios = {
  TOOL_USAGE_UNKNOWN: ['用量未知', '已暂停 · 本轮缺少用量数据。请核对用量后再发起任务。'],
  TOOL_BUDGET: ['预算耗尽', '已暂停 · 已用完 2,000 个令牌。请缩小任务范围或调整预算。'],
  completed: ['正常完成', '回放完成 · 已生成预览。'],
}
const calls = [
  ['检查画布尺寸', '示例画布为 1920 × 1080 像素。'],
  ['生成构图预览', '示例预览为 480 × 270 像素。'],
]

export function ToolReplay() {
  const [scenario, setScenario] = useState<keyof typeof scenarios>('TOOL_USAGE_UNKNOWN')
  const [step, setStep] = useState(0)
  const [stopped, setStopped] = useState(false)
  // Each simulated call has a start and a finish. Check usage before the second call.
  const end = scenario === 'completed' ? 4 : 2
  const running = !stopped && step > 0 && step < end
  useEffect(() => {
    if (!running) return
    const timer = window.setTimeout(() => setStep(step + 1), 900)
    return () => window.clearTimeout(timer)
  }, [running, step])

  return (
    <section className="ats-replay" aria-label="工具回放">
      <h2>工具回放 <span>离线模拟</span></h2>
      <p>仅使用示例数据，不调用工具，不产生费用。</p>
      <div className="ats-replay-controls">
        <select aria-label="模拟情景" disabled={running} value={scenario} onChange={event => {
          setScenario(event.target.value as keyof typeof scenarios)
          setStep(0)
          setStopped(false)
        }}>
          {Object.entries(scenarios).map(([code, [label]]) => <option key={code} value={code}>{label}</option>)}
        </select>
        <button onClick={() => {
          if (running) setStopped(true)
          else {
            setStopped(false)
            setStep(1)
          }
        }}>
          {!running && <Icon name={step ? 'refresh' : 'play'} />}
          {running ? '停止回放' : step ? '重新回放' : '开始回放'}
        </button>
      </div>
      {step > 0 && <ol>
        {calls.map(([name, result], index) => {
          const progress = step - index * 2
          const status = progress >= 2 ? '已完成' : progress <= 0 ? '未启动' : stopped ? '已停止' : '进行中'
          return <li key={name}>
            {progress >= 2 ? <details>
              <summary>{name}</summary>
              <p>{result}</p>
            </details> : name}
            <span>{status}</span>
          </li>
        })}
      </ol>}
      <p role="status">{stopped ? '回放已停止' : running ? '正在回放…' : step ? scenarios[scenario][1] : ''}</p>
    </section>
  )
}
