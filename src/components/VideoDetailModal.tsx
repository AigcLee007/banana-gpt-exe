// 视频详情弹窗组件

import { useEffect, useState, useRef } from 'react'
import { linkH3Task, retryH3Save, useVideoStore } from '../videoStore'
import { useCloseOnEscape } from '../hooks/useCloseOnEscape'
import { usePreventBackgroundScroll } from '../hooks/usePreventBackgroundScroll'
import { useMediaBlobUrl } from '../hooks/useMediaBlobUrl'
import { getMediaBlobUrl } from '../lib/videoDb'
import { formatVideoMode, formatVideoResolution, getVideoModelDefinition } from '../lib/videoModels'
import { CloseIcon } from './icons'
import { serializeVideoPrompt } from '../lib/videoPromptMentions'
import type { VideoTaskRecord } from '../lib/videoTypes'
import { formatVideoTaskError } from '../lib/videoApi'

export default function VideoDetailModal() {
  const {
    detailTaskId,
    tasks,
    setDetailTask,
    toggleFavorite,
    deleteTask,
    cancelTask,
    reuseTaskConfig,
  } = useVideoStore()

  const videoRef = useRef<HTMLVideoElement>(null)
  const modalRef = useRef<HTMLDivElement>(null)
  useCloseOnEscape(Boolean(detailTaskId), () => setDetailTask(null))
  usePreventBackgroundScroll(Boolean(detailTaskId), modalRef)

  const task = tasks.find((t) => !t.workbench && t.id === detailTaskId)

  const videoUrl = useMediaBlobUrl(task?.outputVideoId, getMediaBlobUrl)

  if (!task) return null

  const paused = (task.status === 'queued' || task.status === 'running') &&
    (task.submissionUncertain || task.receiptUnsaved || task.apiProfile?.needsH3Auth)
  const handleClose = () => {
    setDetailTask(null)
  }

  const handleDownload = async () => {
    if (!videoUrl) return
    const a = document.createElement('a')
    a.href = videoUrl
    a.download = `video-${task.id}.mp4`
    a.click()
  }

  const handleCopyPrompt = () => {
    navigator.clipboard.writeText(serializeVideoPrompt(task.prompt, task.inputs.refItems ?? [], false))
  }

  const handleReuseConfig = () => {
    reuseTaskConfig(task.id)
    handleClose()
  }

  const handleDelete = async () => {
    if (confirm('确定删除这个视频任务吗？')) {
      await deleteTask(task.id)
      handleClose()
    }
  }

  const handleCancel = () => {
    if (confirm('停止本机跟踪？上游任务与计费可能继续。')) {
      cancelTask(task.id)
    }
  }

  return (
    <div ref={modalRef} className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div role="dialog" aria-modal="true" aria-label="视频详情" className="bg-[color:var(--app-bg)] text-[color:var(--app-text)] rounded-2xl shadow-2xl max-w-6xl w-full max-h-[90vh] overflow-hidden flex flex-col">
        {/* 头部 */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[color:var(--app-border)]">
          <h2 className="text-lg font-semibold text-[color:var(--app-text)]">视频详情</h2>
          <button
            aria-label="关闭视频详情"
            onClick={handleClose}
            className="text-[color:var(--app-text-muted)] hover:text-[color:var(--app-text)] transition-colors"
          >
            <CloseIcon className="w-5 h-5" />
          </button>
        </div>

        {/* 内容 */}
        <div className="flex-1 overflow-y-auto p-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* 左侧：播放器 */}
            <div className="space-y-4">
              {paused ? <VideoRecovery key={task.id} task={task} /> : task.status === 'done' && videoUrl ? (
                <video
                  ref={videoRef}
                  src={videoUrl}
                  controls
                  className="w-full rounded-xl bg-black"
                  style={{ aspectRatio: task.params.aspectRatio }}
                />
              ) : task.status === 'running' || task.status === 'queued' ? (
                <div className="w-full aspect-video rounded-xl bg-[color:var(--app-surface-elevated)] flex items-center justify-center text-[color:var(--app-text-muted)]">
                  {task.processing ? '处理中：正在下载并保存视频' : task.status === 'queued' ? '排队中' : `生成中${typeof task.progress === 'number' && Number.isFinite(task.progress) ? ` ${Math.min(100, Math.max(0, Math.round(task.progress)))}%` : ''}`}
                </div>
              ) : task.status === 'error' ? (
                <div className="w-full aspect-video rounded-xl bg-red-500/10 border border-red-500/30 flex items-center justify-center text-red-500">
                  生成失败
                </div>
              ) : (
                <div className="w-full aspect-video rounded-xl bg-[color:var(--app-surface-elevated)] flex items-center justify-center text-[color:var(--app-text-muted)]">
                  {task.status === 'done' ? '视频预览不可用' : '已停止跟踪'}
                </div>
              )}

              {/* 操作按钮 */}
              <div className="flex flex-wrap gap-2">
                {task.status === 'done' && (
                  <>
                    <button
                      onClick={handleDownload}
                      className="px-4 py-2 rounded-xl bg-blue-500 hover:bg-blue-600 text-white font-medium transition-colors"
                    >
                      下载视频
                    </button>
                    <button
                      onClick={() => toggleFavorite(task.id)}
                      className={`px-4 py-2 rounded-xl font-medium transition-colors ${
                        task.isFavorite
                          ? 'bg-yellow-500 text-white'
                          : 'bg-[color:var(--app-surface-elevated)] text-[color:var(--app-text)] hover:bg-[color:var(--app-bg-soft)]'
                      }`}
                    >
                      {task.isFavorite ? '★ 已收藏' : '☆ 收藏'}
                    </button>
                  </>
                )}
                {(task.status === 'running' || task.status === 'queued') && (
                  <button
                    onClick={handleCancel}
                    className="px-4 py-2 rounded-xl bg-red-500 hover:bg-red-600 text-white font-medium transition-colors"
                  >
                    停止跟踪
                  </button>
                )}
                <button
                  onClick={handleCopyPrompt}
                  className="px-4 py-2 rounded-xl bg-[color:var(--app-surface-elevated)] hover:bg-[color:var(--app-bg-soft)] text-[color:var(--app-text)] font-medium transition-colors"
                >
                  复制提示词
                </button>
                {!paused && <button
                  onClick={handleReuseConfig}
                  className="px-4 py-2 rounded-xl bg-[color:var(--app-surface-elevated)] hover:bg-[color:var(--app-bg-soft)] text-[color:var(--app-text)] font-medium transition-colors"
                >
                  {task.status === 'error' || task.status === 'canceled' ? '调整后重试' : '复用配置'}
                </button>}
                <button
                  onClick={handleDelete}
                  className="px-4 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-500 font-medium transition-colors"
                >
                  删除
                </button>
              </div>
            </div>

            {/* 右侧：参数和信息 */}
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-medium text-[color:var(--app-text-muted)] mb-2">提示词</h3>
                <p className="text-[color:var(--app-text)] whitespace-pre-wrap">{serializeVideoPrompt(task.prompt, task.inputs.refItems ?? [], false) || '无'}</p>
              </div>

              <div>
                <h3 className="text-sm font-medium text-[color:var(--app-text-muted)] mb-2">参数</h3>
                <div className="space-y-1 text-sm text-[color:var(--app-text)]">
                  <div className="flex justify-between">
                    <span className="text-[color:var(--app-text-muted)]">模式</span>
                    <span>{formatVideoMode(task.mode)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[color:var(--app-text-muted)]">模型</span>
                    <span>{getVideoModelDefinition(task.model)?.displayName ?? task.model}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[color:var(--app-text-muted)]">时长</span>
                    <span>{task.params.duration}秒</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[color:var(--app-text-muted)]">分辨率</span>
                    <span>{formatVideoResolution(task.params.resolution)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[color:var(--app-text-muted)]">比例</span>
                    <span>{task.params.aspectRatio}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[color:var(--app-text-muted)]">音频</span>
                    <span>{task.params.audio ? '开启' : '关闭'}</span>
                  </div>
                  {task.params.seed && (
                    <div className="flex justify-between">
                      <span className="text-[color:var(--app-text-muted)]">种子</span>
                      <span>{task.params.seed}</span>
                    </div>
                  )}
                </div>
              </div>

              {task.error && (
                <div>
                  <h3 className="text-sm font-medium text-[color:var(--app-text-muted)] mb-2">错误信息</h3>
                  <p className="text-red-500 text-sm">{formatVideoTaskError(task.error)}</p>
                </div>
              )}

              <div>
                <h3 className="text-sm font-medium text-[color:var(--app-text-muted)] mb-2">统计</h3>
                <div className="space-y-1 text-sm text-[color:var(--app-text)]">
                  <div className="flex justify-between">
                    <span className="text-[color:var(--app-text-muted)]">创建时间</span>
                    <span>{new Date(task.createdAt).toLocaleString()}</span>
                  </div>
                  {task.finishedAt && (
                    <div className="flex justify-between">
                      <span className="text-[color:var(--app-text-muted)]">完成时间</span>
                      <span>{new Date(task.finishedAt).toLocaleString()}</span>
                    </div>
                  )}
                  {task.elapsed && (
                    <div className="flex justify-between">
                      <span className="text-[color:var(--app-text-muted)]">耗时</span>
                      <span>{Math.round(task.elapsed / 1000)}秒</span>
                    </div>
                  )}
                  {task.estimatedCredits && (
                    <div className="flex justify-between">
                      <span className="text-[color:var(--app-text-muted)]">预估积分</span>
                      <span>{getVideoModelDefinition(task.model)?.pricePerRequestYuan !== undefined ? String(task.estimatedCredits) : task.estimatedCredits.toFixed(1)} 💎</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function VideoRecovery({ task }: { task: VideoTaskRecord }) {
  const [remoteId, setRemoteId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const bridge = window.workbench
  const edited = useRef(false)
  useEffect(() => {
    if (!bridge || !task.submissionUncertain || !task.apiProfile || window.__AAP__?.baseUrl) return
    let live = true
    bridge.h3Receipt({ localId: task.id, profileId: task.apiProfile.profileId }).then(id => {
      if (live && !edited.current && id) setRemoteId(id)
    }).catch(() => {}) // Manual lookup stays available if system storage is locked.
    return () => { live = false }
  }, [bridge, task.id, task.apiProfile?.profileId, task.submissionUncertain])
  async function recover() {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      if (task.receiptUnsaved) await retryH3Save(task.id)
      else if (bridge) await linkH3Task(task.id, remoteId.trim(), bridge)
    } catch (reason) {
      const code = String(reason)
      if (task.receiptUnsaved) setError('本机保存仍未成功，请检查磁盘空间。')
      else if (code.endsWith('DUPLICATE_VIDEO')) setError('该 ID 已关联其他视频任务，请核对记录。')
      else if (code.endsWith('BAD_VIDEO_ID')) setError('请填写任务 ID，不要粘贴网址。')
      else if (/(NO_CREDENTIAL|CREDENTIAL_UNAVAILABLE|UNAUTHORIZED|FORBIDDEN)$/.test(code))
        setError('请到工作台连接验证并保存有权访问该任务的本站密钥。')
      else setError('未能关联任务，请检查 ID、访问权限和网络后再试。')
    } finally { setBusy(false) }
  }
  return (
    <section className="space-y-3 rounded-xl bg-[color:var(--app-surface-elevated)] p-5 text-sm leading-relaxed text-[color:var(--app-text)]">
      <h3 className="font-semibold">{task.receiptUnsaved ? '任务已提交，本机保存失败' : task.submissionUncertain ? '提交结果待确认' : '视频任务等待授权'}</h3>
      {task.receiptUnsaved ? (
        <p>关闭前请记下任务 ID，释放空间后重试保存。<code className="block select-all break-all">{task.remoteTaskId}</code></p>
      ) : task.submissionUncertain ? (
        <>
          <p>本站可能已受理并计费。请先核对提交时间和提示词，避免重复生成。</p>
          {bridge ? (
            <>
              <label className="block">本站视频任务 ID
                <input className="mt-1 block w-full rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-3 py-2"
                  autoComplete="off" maxLength={256} value={remoteId} disabled={busy}
                  onChange={event => { edited.current = true; setRemoteId(event.target.value); setError('') }} />
              </label>
              <p className="text-[color:var(--app-text-muted)]">使用已保存的工作台密钥核对 ID，关联后仅续查和下载，不会重新提交。</p>
            </>
          ) : <p>请在启用工作台的桌面客户端中关联任务。</p>}
        </>
      ) : <p>请在「工作台连接 → 检查旧版数据」中重新授权，再进入视频创作页。</p>}
      {(task.receiptUnsaved || (task.submissionUncertain && bridge)) && (
        <button type="button" onClick={recover} disabled={busy || (!task.receiptUnsaved && !remoteId.trim())}
          className="rounded-xl bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700 disabled:opacity-50">
          {busy ? '正在处理…' : task.receiptUnsaved ? '重试本机保存' : '核对并继续跟踪'}
        </button>
      )}
      {error && <p role="alert" className="text-red-500">{error}</p>}
    </section>
  )
}
