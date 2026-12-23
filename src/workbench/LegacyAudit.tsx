import { useState } from 'react'
import { encryptVideoTask, reauthorizeVideoTask } from '../videoStore'
import { startupAudit } from './runtime/migrateCredentials'
import type { WorkbenchBridge } from './runtime/contracts'
import { auditVideoCredentials, queryH3, type H3Candidate } from './runtime/videoAudit'

export function LegacyAudit({ bridge, connected }: { bridge: WorkbenchBridge; connected: boolean }) {
  const [tasks, setTasks] = useState<H3Candidate[]>([])
  const [scanning, setScanning] = useState(false)
  const [video, setVideo] = useState<Awaited<ReturnType<typeof auditVideoCredentials>>>()
  const settings = startupAudit()

  const [notice, setNotice] = useState('')
  async function inspect(notice = '') {
    setNotice(notice)
    setScanning(true)
    try {
      const found: H3Candidate[] = []
      const result = await auditVideoCredentials((item) => found.push(item))
      setTasks(
        result.unreadable
          ? []
          : found.sort((a, b) => Number(!!b.needsAuth) - Number(!!a.needsAuth) || b.createdAt - a.createdAt),
      )
      setVideo(result)
    } finally {
      setScanning(false)
    }
  }

  return (
    <div className="wb-audit">
      <button type="button" disabled={scanning} onClick={() => inspect()} aria-expanded={!!video}>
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
              {video.withKey} 个视频任务保存了明文密钥，其中 {video.pendingWithKey} 个仍在处理。
            </p>
          )}
          <small>检查仅在本机读取数据。更换工作台密钥不会修改旧配置，也不会重新提交视频任务。</small>
          {notice && <p>{notice}</p>}
          {!scanning &&
            tasks.length > 0 &&
            (connected ? (
              <Progress bridge={bridge} tasks={tasks} onEncrypted={inspect} />
            ) : (
              <p>请先验证并保存本站密钥，再查询进度或重新授权。</p>
            ))}
        </div>
      )}
    </div>
  )
}

function Progress({
  bridge,
  tasks,
  onEncrypted,
}: {
  bridge: WorkbenchBridge
  tasks: H3Candidate[]
  onEncrypted: (notice: string) => Promise<void>
}) {
  const [id, setId] = useState(tasks[0].id)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const selected = tasks.find((task) => task.id === id)
  const needsAuth = selected?.needsAuth
  async function check(encrypt = false) {
    setBusy(true)
    setMessage('')
    try {
      if (needsAuth) {
        await reauthorizeVideoTask(id, bridge)
        await onEncrypted('任务已重新授权，进入视频创作页即可继续。')
        return
      }
      if (encrypt) {
        await encryptVideoTask(id, bridge)
        await onEncrypted('已加密此任务密钥，原记录中的明文已移除。')
        return
      }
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
      else if (needsAuth) setMessage('未能确认该任务的访问权限，原记录未修改。')
      else setMessage(encrypt ? '加密未完成，请重新检查旧版数据后重试。' : '暂时无法查询，请稍后重试。')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="wb-h3">
      <small>
        {needsAuth
          ? '使用当前工作台密钥向本站核对任务 ID，验证通过后替换此任务凭据，不会重新生成视频。'
          : '仅向本站查询进度。未迁移的任务会在工作台保存加密快照。'}
      </small>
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
            H3 #{index + 1} {task.needsAuth ? '待授权' : task.encrypted ? '已加密' : ''}{' '}
            {task.createdAt ? new Date(task.createdAt).toLocaleString() : ''}
          </option>
        ))}
      </select>
      <button type="button" onClick={() => check()} disabled={busy}>
        {busy ? '正在处理…' : needsAuth ? '重新授权此任务' : '查询 H3 进度'}
      </button>
      {!needsAuth && !selected?.encrypted && (
        <>
          <small>
            加密将替换此任务的明文密钥。断开工作台后仍能续查，旧版客户端无法读取。完成或取消时移除任务密文。
          </small>
          <button type="button" disabled={busy} onClick={() => check(true)}>
            加密此任务密钥
          </button>
        </>
      )}
      {message && <p>{message}</p>}
    </div>
  )
}
