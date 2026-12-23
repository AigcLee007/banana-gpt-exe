import { useState } from 'react'
import { startupAudit } from './runtime/migrateCredentials'
import { auditVideoCredentials } from './runtime/videoAudit'

export function LegacyAudit() {
  const [scanning, setScanning] = useState(false)
  const [video, setVideo] = useState<Awaited<ReturnType<typeof auditVideoCredentials>>>()
  const settings = startupAudit()

  async function inspect() {
    setScanning(true)
    try {
      setVideo(await auditVideoCredentials())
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
        </div>
      )}
    </div>
  )
}
