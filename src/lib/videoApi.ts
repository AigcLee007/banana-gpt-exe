// 视频接口统一层

import type { VideoTaskRecord, VideoApiProfileSnapshot } from './videoTypes'
import type { VideoAdapterId } from './videoModels'
import type { H3Post, WorkbenchBridge } from '../workbench/runtime/contracts'
import { isProjectVideoRoute, eligibleH3 } from '../workbench/runtime/videoAudit'
import { isSiteUrl } from '../workbench/runtime/migrateCredentials'
import { h3Adapter } from './videoAdapters/h3'
import { grokAdapter } from './videoAdapters/grok'
import { omniAdapter } from './videoAdapters/omni'
import { sdAdapter } from './videoAdapters/sd'
import { wanAdapter } from './videoAdapters/wan'
import { sdMediaAdapter } from './videoAdapters/sdMedia'
import { buildVideoApiUrl } from './videoTransport'
import { desktopApiFetch } from './desktopApiFetch'
import { formatHttpApiError, HTTP_ERROR_GUIDANCE } from './apiErrors'

export interface VideoRequest {
  nativeAccount?: boolean
  task: VideoTaskRecord
  profile: VideoApiProfileSnapshot
  signal?: AbortSignal
}

export interface RequestSpec {
  url: string
  init: RequestInit
}

export interface PollResult {
  status: 'queued' | 'running' | 'succeeded' | 'failed'
  progress?: number
  error?: string
  videoUrl?: string
}

export interface VideoAdapter {
  redactServiceErrors?: boolean
  buildSubmit(request: VideoRequest): Promise<RequestSpec>
  parseSubmit(res: unknown): { taskId: string; status?: 'queued' | 'running' }
  buildPoll(taskId: string, profile: VideoApiProfileSnapshot): RequestSpec
  parsePoll(res: unknown): PollResult
  buildContent(taskId: string, profile: VideoApiProfileSnapshot): RequestSpec
}

const adapters: Record<VideoAdapterId, VideoAdapter> = {
  h3: h3Adapter,
  grok: grokAdapter,
  omni: omniAdapter,
  sd: sdAdapter,
  wan: wanAdapter,
  sdMedia: sdMediaAdapter,
}

export function formatVideoApiError(status: number, rawText: string, phase = '提交', model?: string): string {
  let payload: unknown
  try {
    payload = rawText ? JSON.parse(rawText) : undefined
  } catch {
    payload = undefined
  }
  const detail = findVideoErrorDetail(payload) || rawText.trim() || `HTTP ${status}`
  return `${phase}失败（${status}）：${formatVideoTaskError(detail, status, model)}`
}

/** Converts relay/provider wording into a message that a video-workbench user can act on. */
export function formatVideoTaskError(detail: string, status?: number, model?: string): string {
  const message = detail.trim()
  const wrapped = message.match(/^(提交|查询|下载)失败\s*[（(](\d+)[）)]\s*[:：]\s*([\s\S]*)$/)
  if (wrapped) return formatVideoApiError(Number(wrapped[2]), wrapped[3], wrapped[1], model)
  if (status === 413) return '上传内容过大。若素材已清空，请先点击「调整后重试」恢复素材。点击「压缩」可缩小参考图，也可以减少素材后重试'
  const codeOnly = /^http\s+([45]\d{2})$/i.exec(message)
  if (status === undefined && codeOnly) return formatHttpApiError(Number(codeOnly[1]))
  if (message.startsWith('{')) {
    try {
      const nested = findVideoErrorDetail(JSON.parse(message))
      if (nested && nested !== message) return formatVideoTaskError(nested, status, model)
    } catch { /* Non-JSON error text is handled below. */ }
  }
  const lower = message.toLowerCase()
  const invalidKeyMessage = 'API Key 无效或无权使用该视频模型，请在设置 → API 配置中检查密钥和模型权限'
  if (!message || codeOnly || message.startsWith('<')) {
    if (status === 401 || status === 403) return invalidKeyMessage
    if (status === 404) return '视频任务不存在或已过期'
    return HTTP_ERROR_GUIDANCE[status ?? 0] ?? '视频请求未成功，请稍后重试'
  }
  if (lower.includes('grok_imagine_video_api_key is not configured') || lower.includes('api key is not configured') || lower.includes('api_key is not configured') || message.includes('视频服务尚未配置密钥') || message.includes('视频 API 配置缺少 API Key')) {
    return '请先在设置 → API 配置中填写 API Key'
  }
  if (message.includes('视频服务认证失败，请联系管理员检查 API Key')) return invalidKeyMessage
  // Keep actionable Chinese messages stable when stored errors are formatted again.
  if (/[一-鿿]/.test(message)) return message
  if (/(?:invalid|incorrect|expired|missing)\s+(?:api[ _]?key|key)|authentication|unauthorized/i.test(lower)) {
    return invalidKeyMessage
  }
  if (lower.includes('invalid image') || lower.includes('image') && (lower.includes('invalid') || lower.includes('unsupported') || lower.includes('read'))) {
    return '参考图片无效或无法读取，请换一张 PNG/JPEG 图片'
  }
  if (lower.includes('prompt') && (lower.includes('required') || lower.includes('missing') || lower.includes('empty'))) {
    return '请填写视频提示词，或上传一张图片'
  }
  if (lower.includes('seconds') || lower.includes('duration')) {
    if (model === 'sd2.5-10-全') return '视频时长固定为 30 秒'
    if (model === 'sd2-933-3' || model === 'sd2-933-全') return '视频时长必须是 4 到 15 秒的整数'
    return model === 'wan3.0-video-720p' ? '视频或参考素材时长不符合当前模型要求，请检查时长设置' : '视频时长必须是 1 到 15 秒'
  }
  if (lower.includes('aspect_ratio') || lower.includes('aspect ratio')) return '画面比例不受支持，请重新选择'
  if (lower.includes('resolution')) return '清晰度不受支持，请重新选择'
  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('network error')) {
    return '无法连接视频服务，请检查网络后重试'
  }
  if (status === 401 || status === 403) return invalidKeyMessage
  if (status === 404) return '视频任务不存在或已过期'
  return HTTP_ERROR_GUIDANCE[status ?? 0] ?? '视频请求未成功，请检查参数后重试'
}

function findVideoErrorDetail(payload: unknown): string | undefined {
  if (!payload || typeof payload !== 'object') return undefined
  const record = payload as Record<string, unknown>
  const nested = record.data && typeof record.data === 'object' ? record.data as Record<string, unknown> : undefined
  for (const value of [record.error, record.fail_reason, record.message, nested?.error, nested?.fail_reason, nested?.message]) {
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (value && typeof value === 'object') return findVideoErrorDetail(value) || JSON.stringify(value)
  }
  return undefined
}

export async function submitVideoTask(
  task: VideoTaskRecord,
  signal?: AbortSignal,
  accountId?: string,
): Promise<{ remoteTaskId: string; status: 'queued' | 'running'; recoverable: boolean; sealedH3?: string }> {
  const adapter = adapters[task.adapter]
  const profile = task.apiProfile
  if (!adapter || !profile) throw new Error('视频任务缺少有效的 API 配置')

  signal?.throwIfAborted()
  const nativeH3 = typeof window !== 'undefined' && window.workbench && !window.__AAP__?.baseUrl &&
    (task.adapter === 'h3' || (accountId && isProjectVideoRoute(task))) && profile.profileId !== 'portal-managed' && isSiteUrl(profile.baseUrl)
  if (accountId !== undefined && (!accountId || !nativeH3 || profile.profileId !== 'workbench' || profile.apiKey)) {
    throw Error('工作台连接已变更，请重新选择扣费账户')
  }
  const { url, init } = await adapter.buildSubmit({ task, profile, signal, ...(accountId ? {nativeAccount:true} : {}) })
  signal?.throwIfAborted()
  if (nativeH3) return submitNativeH3(window.workbench!, task.id, profile, init.body, signal, accountId)
  const response = await desktopApiFetch(url, { ...init, ...(signal ? { signal } : {}) }, profile.baseUrl)
  if (!response.ok) {
    const text = await response.text()
    throw new Error(formatVideoApiError(response.status, adapter.redactServiceErrors ? '' : text, '提交', task.model))
  }
  const { taskId, status } = adapter.parseSubmit(await response.json())
  return { remoteTaskId: taskId, status: status || 'queued', recoverable: true }
}

async function submitNativeH3(
  bridge: WorkbenchBridge, localId: string, profile: VideoApiProfileSnapshot,
  body: RequestInit['body'], signal?: AbortSignal, accountId?: string,
) {
  const ids = { localId, profileId: profile.profileId, ...(accountId ? { accountId } : { apiKey: profile.apiKey.trim() }) }
  let post: H3Post
  if (typeof body === 'string') {
    if (body.length > 128 * 1024 * 1024) throw Error('视频首尾帧编码后超过 128 MiB，请压缩后提交')
    post = { ...ids, payload: JSON.parse(body) }
  } else if (body instanceof FormData) {
    const files: NonNullable<H3Post['files']> = []
    let total = 0
    for (const [field, file] of body.entries()) {
      if (typeof file === 'string') continue
      signal?.throwIfAborted()
      if ((total += file.size) > 128 * 1024 * 1024) throw Error('视频参考素材总计超过 128 MiB，请压缩后提交')
      files.push({field, name:field === 'input_reference' ? 'frame.' + file.type.slice(6) : file.name, mime:file.type, bytes:new Uint8Array(await file.arrayBuffer())})
    }
    post = body.has('input_reference') ? { ...ids, files, payload: {
      model: String(body.get('model')), seconds: String(body.get('seconds')),
      ...(body.has('prompt') ? {prompt: String(body.get('prompt'))} : {}),
      aspect_ratio: String(body.get('aspect_ratio')), resolution: String(body.get('resolution')),
    } } : { ...ids, files, payload: {
      model:String(body.get('model')), prompt:String(body.get('prompt')), seconds:Number(body.get('seconds')),
      metadata:JSON.parse(String(body.get('metadata'))),
    } }
  } else throw Error('视频提交参数无效')
  signal?.throwIfAborted()
  const cancel = () => { void bridge.cancelH3(localId).catch(() => {}) }
  signal?.addEventListener('abort', cancel, {once:true})
  try {
    const result = await bridge.submitH3(post).catch(error => {
      const code = String(error).match(/[A-Z_]+$/)?.[0]
      if (code === 'STALE_PROFILE' || code === 'NO_CREDENTIAL') throw Error('工作台连接已变更，未提交。请重新选择扣费账户。')
      if (code === 'H3_STORAGE_FAILED') throw Error('本机无法保存提交记录，未提交。请检查磁盘空间。')
      if (code === 'CREDENTIAL_UNAVAILABLE') throw Error('无法加密视频任务密钥，未提交。')
      if (code === 'BAD_REQUEST') throw Error('视频参数或参考素材无效，未提交。')
      throw Error('H3_RESULT_UNKNOWN')
    })
    if ('rejected' in result) throw Error(formatVideoApiError(result.rejected, '', '提交', post.payload.model))
    return { ...result, recoverable:true }
  } finally {
    signal?.removeEventListener('abort', cancel)
  }
}

function desktopH3(task: VideoTaskRecord, remoteId: string) {
  const bridge = typeof window === 'undefined' ? undefined : window.workbench
  if (task.workbench && (!bridge || !isProjectVideoRoute(task) || window.__AAP__?.baseUrl || !isSiteUrl(task.apiProfile?.baseUrl))) throw Error('工作台视频连接不可用')
  if (!bridge || (task.adapter !== 'h3' && !isProjectVideoRoute(task)) || !isSiteUrl(task.apiProfile?.baseUrl) ||
      task.apiProfile?.profileId === 'portal-managed' || window.__AAP__?.baseUrl) return
  const request = eligibleH3(task)
  if (!request || request.remoteId !== remoteId) throw Error('视频任务配置与原始记录不匹配')
  return { bridge, request }
}

function h3Failure(error: unknown, phase: '查询' | '下载'): never {
  const code = String(error).match(/[A-Z_]+$/)?.[0]
  switch (code) {
    case 'UNAUTHORIZED': throw Error(formatVideoApiError(401, '', phase))
    case 'FORBIDDEN': throw Error(formatVideoApiError(403, '', phase))
    case 'VIDEO_NOT_FOUND': throw Error(formatVideoApiError(404, '', phase))
    case 'VIDEO_REDIRECT': throw Error('视频结果地址无效，已阻止跳转')
    case 'VIDEO_TOO_LARGE': throw Error('视频文件超过 128 MiB，已停止下载')
    case 'BAD_CONTENT': throw Error('下载结果不是视频文件或格式不受支持')
    case 'BAD_VIDEO': throw Error('视频查询返回未知状态或任务标识不匹配')
    case 'BAD_REQUEST':
    case 'PROFILE_MISMATCH': throw Error('视频任务配置与原始记录不匹配')
    case 'CREDENTIAL_UNAVAILABLE': throw Error('无法读取视频任务凭据，请检查系统加密授权')
    default: throw Error('视频服务暂时不可用，请稍后重试')
  }
}

export async function pollVideoTask(
  remoteTaskId: string,
  task: VideoTaskRecord,
): Promise<PollResult> {
  const adapter = adapters[task.adapter]
  const profile = task.apiProfile
  if (!adapter || !profile) throw new Error('视频任务缺少有效的 API 配置')

  const desktop = desktopH3(task, remoteTaskId)
  if (desktop) return desktop.bridge.resumeH3(desktop.request).catch(error => h3Failure(error, '查询'))

  const { url, init } = adapter.buildPoll(remoteTaskId, profile)
  const response = await desktopApiFetch(url, init, profile.baseUrl)
  if (!response.ok) {
    const text = await response.text()
    throw new Error(formatVideoApiError(response.status, adapter.redactServiceErrors ? '' : text, '查询', task.model))
  }
  return adapter.parsePoll(await response.json())
}

export async function downloadVideoContent(
  remoteTaskId: string,
  task: VideoTaskRecord,
  videoUrl?: string,
): Promise<Blob> {
  const adapter = adapters[task.adapter]
  const profile = task.apiProfile
  if (!adapter || !profile) throw new Error('视频任务缺少有效的 API 配置')

  const desktop = desktopH3(task, remoteTaskId)
  if (desktop) {
    if (videoUrl) throw Error('视频结果地址无效，已阻止跳转')
    const result = await desktop.bridge.downloadH3(desktop.request).catch(error => h3Failure(error, '下载'))
    return new Blob([result.bytes], { type: result.mime })
  }

  if (videoUrl) {
    const rawUrl = videoUrl.trim()
    if (!rawUrl) throw new Error('视频结果地址为空，请稍后重试')

    const contentSpec = adapter.buildContent(remoteTaskId, profile)
    const authInit: RequestInit = { headers: contentSpec.init.headers }
    let url = rawUrl
    let init: RequestInit = {}
    const useRelayPath = (path: string) => {
      const normalized = path.replace(/^\/+/, '')
      const apiPath = normalized.toLowerCase().startsWith('v1/') ? normalized.slice(3) : normalized
      url = buildVideoApiUrl(profile, apiPath, true)
      init = authInit
    }

    if (rawUrl.startsWith('/api-proxy/')) {
      init = authInit
    } else if (rawUrl.startsWith('/')) {
      useRelayPath(rawUrl)
    } else if (!/^[a-z][a-z\d+.-]*:\/\//i.test(rawUrl)) {
      useRelayPath(rawUrl)
    } else {
      try {
        const parsed = new URL(rawUrl)
        const profileOrigin = new URL(profile.baseUrl).origin
        if (parsed.origin === profileOrigin && parsed.pathname.toLowerCase().includes('/v1/')) {
          useRelayPath(`${parsed.pathname}${parsed.search}`)
        } else if (typeof window !== 'undefined' && parsed.origin === window.location.origin && parsed.pathname.startsWith('/api-proxy/')) {
          init = authInit
        }
      } catch {
        throw new Error('视频结果地址无效，请稍后重试')
      }
    }

    const response = Object.keys(init).length
      ? await desktopApiFetch(url, init, profile.baseUrl)
      : await desktopApiFetch(url, undefined, profile.baseUrl)
    if (!response.ok) throw new Error(formatVideoApiError(response.status, '', '下载', task.model))
    return readVideoBlob(response)
  }

  const { url, init } = adapter.buildContent(remoteTaskId, profile)
  const response = await desktopApiFetch(url, init, profile.baseUrl)
  if (!response.ok) {
    const text = await response.text()
    throw new Error(formatVideoApiError(response.status, adapter.redactServiceErrors ? '' : text, '下载', task.model))
  }
  return readVideoBlob(response)
}

async function readVideoBlob(response: Response): Promise<Blob> {
  const blob = await response.blob()
  const head = new Uint8Array(await blob.slice(0, 64).arrayBuffer())
  const textHead = new TextDecoder().decode(head).trimStart().toLowerCase()
  const contentType = (response.headers.get('content-type') || blob.type || '').split(';', 1)[0].trim().toLowerCase()
  const htmlOrJson = textHead.startsWith('<!doctype html') || textHead.startsWith('<html') || textHead.startsWith('<head') || textHead.startsWith('<script') || textHead.startsWith('{') || textHead.startsWith('[')
  const mp4 = head.length >= 8 && String.fromCharCode(...head.slice(4, 8)) === 'ftyp'
  const webm = head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3
  const isVideo = contentType.startsWith('video/') || mp4 || webm
  if (htmlOrJson || !isVideo) throw new Error('下载结果不是视频文件，请检查中转站返回的 object 地址')
  if (blob.type || !mp4) return blob
  return new Blob([blob], { type: 'video/mp4' })
}
