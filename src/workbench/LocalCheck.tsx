import { useEffect, useState } from 'react'
import { followRun, type RunView } from './timeline'

const labels = {
  running: '自检中…',
  completed: '自检完成',
  cancelled: '已停止',
  failed: '自检失败',
}

function readLastRun(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function LocalCheck({ profileId }: { profileId?: string }) {
  const bridge = window.workbench
  const key = `workbench:local:virtual:diagnostics:${profileId ?? 'default'}`
  const [runId, setRunId] = useState(() => readLastRun(key))
  const [view, setView] = useState<RunView | null>(null)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState('')
  const [stopFailed, setStopFailed] = useState<string | null>(null)

  useEffect(() => {
    if (!bridge || !runId) return
    // This bounded diagnostic takes two 900 ms steps. Reconcile a lost final broadcast.
    const timeout = window.setTimeout(() => {
      unsubscribe()
      unsubscribe = followRun(bridge, runId, update, unavailable)
    }, 6000)
    const deadline = window.setTimeout(unavailable, 12000)
    function clearTimers() {
      window.clearTimeout(timeout)
      window.clearTimeout(deadline)
    }
    function unavailable() {
      clearTimers()
      setView(null)
      setError('无法恢复自检记录，请重启客户端后重试。')
      setRunId(null)
    }
    function update(next: RunView) {
      setView(next)
      if (next.status !== 'running') clearTimers()
    }
    let unsubscribe = followRun(bridge, runId, update, unavailable)
    return () => {
      clearTimers()
      unsubscribe()
    }
  }, [bridge, runId])

  if (!bridge) return <div className="ats-empty">请在桌面安装版中运行本地自检。</div>

  async function start() {
    if (!bridge) return
    setStarting(true)
    setRunId(null)
    setView(null)
    setError('')
    try {
      const id = crypto.randomUUID()
      await bridge.start({
        profileId: 'local', projectId: 'virtual', threadId: 'diagnostics', modelId: 'local-check',
        mode: 'chat', permission: 'readOnly', input: '', runId: id,
      })
      try {
        localStorage.setItem(key, id)
      } catch {
        setError('无法保存记录，重启后将无法恢复本次自检。')
      }
      setRunId(id)
    } catch {
      setError('自检启动失败，请稍后重试。')
    } finally {
      setStarting(false)
    }
  }

  const running = runId && view?.status === 'running'
  return (
    <section className="ats-empty">
      <h2>本地自检</h2>
      <p>检查任务启动、停止和记录回放。全程不联网，不执行命令。</p>
      {running ? (
        <button onClick={() => bridge.stop(runId).catch(() => setStopFailed(runId))}>停止自检</button>
      ) : (
        <button disabled={starting || Boolean(runId && !view)} onClick={start}>运行本地自检</button>
      )}
      <p role="status">
        {starting ? '正在启动…' : view ? labels[view.status] : runId ? '正在恢复记录…' : ''}
      </p>
      {view?.text && <p style={{ whiteSpace: 'pre-wrap' }}>{view.text}</p>}
      {running && stopFailed === runId && <p role="alert">停止请求失败，请重试。</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
