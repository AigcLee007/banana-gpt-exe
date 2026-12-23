import { useState } from 'react'
import { startupAudit } from './runtime/migrateCredentials'
import type { WorkbenchBridge } from './runtime/contracts'
import { auditVideoCredentials, queryH3, type H3Candidate } from './runtime/videoAudit'

export function LegacyAudit({ bridge, connected }: { bridge: WorkbenchBridge; connected: boolean }) {
  const [tasks, setTasks] = useState<H3Candidate[]>([])
  const [scanning, setScanning] = useState(false)
  const [video, setVideo] = useState<Awaited<ReturnType<typeof auditVideoCredentials>>>()
  const settings = startupAudit()

  async function inspect() {
    setScanning(true)
    try {
      const found: H3Candidate[] = []
      const result = await auditVideoCredentials((item) => found.push(item))
      setTasks(result.unreadable ? [] : found.sort((a, b) => b.createdAt - a.createdAt))
      setVideo(result)
    } finally {
      setScanning(false)
    }
  }

  return (
    <div className="wb-audit">
      <button type="button" disabled={scanning} onClick={inspect} aria-expanded={!!video}>
        {scanning ? '正在检查…' : '检查旧版数据'}
      </button>
      {video && (
        <div role="status">
          <p>
            {settings && !settings.unreadable
              ? `启动时有 ${settings.withKey} 个配置含密钥，其中 ${settings.site} 个本站配置。`
              : '启动时未能读取旧版配置。'}
          </p>
          {video.unreadable > 0 ? (
            <p>部分视频记录无法读取，暂时不能确认总数。</p>
          ) : (
            <p>
              {video.withKey} 个视频任务保存了历史密钥，其中 {video.pendingWithKey} 个仍在处理。
            </p>
          )}
          <small>检查仅在本机读取数据。更换工作台密钥不会修改旧配置，也不会重新提交视频任务。</small>
          {!scanning &&
            tasks.length > 0 &&
            (connected ? (
              <Progress bridge={bridge} tasks={tasks} />
            ) : (
              <p>加密保存本站密钥后，可查询 H3 视频进度。</p>
            ))}
        </div>
      )}
    </div>
  )
}

function Progress({ bridge, tasks }: { bridge: WorkbenchBridge; tasks: H3Candidate[] }) {
  const [id, setId] = useState(tasks[0].id)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function check() {
    setBusy(true)
    setMessage('')
    try {
      const result = await queryH3(id, bridge)
      const labels = {
        queued: '排队中',
        running: '生成中',
        succeeded: '已生成',
        failed: '生成失败',
      }
      setMessage(labels[result.status] + (result.status === 'running' ? ' · ' + result.progress + '%' : ''))
    } catch (error) {
      const reason = String(error)
      if (reason.endsWith('PROFILE_MISMATCH')) setMessage('当前密钥与任务不匹配，未发起查询。')
      else if (/(UNAUTHORIZED|FORBIDDEN|NO_CREDENTIAL)$/.test(reason))
        setMessage('授权失效或权限不足，请重新验证任务原密钥。')
      else if (reason.endsWith('TASK_CHANGED')) setMessage('任务已变化，请重新检查旧版数据。')
      else if (reason.endsWith('CREDENTIAL_UNAVAILABLE')) setMessage('无法保存任务凭据，请检查系统授权。')
      else setMessage('暂时无法查询，请稍后重试。')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="wb-h3">
      <small>查询会加密保存匹配的任务密钥，仅向本站读取进度。</small>
      <select
        aria-label="H3 视频任务"
        value={id}
        disabled={busy}
        onChange={(e) => {
          setId(e.target.value)
          setMessage('')
        }}
      >
        {tasks.map((task, index) => (
          <option key={task.id} value={task.id}>
            H3 #{index + 1} {task.createdAt ? new Date(task.createdAt).toLocaleString() : ''}
          </option>
        ))}
      </select>
      <button type="button" onClick={check} disabled={busy}>
        {busy ? '正在查询…' : '查询 H3 进度'}
      </button>
      {message && <p>{message}</p>}
    </div>
  )
}
