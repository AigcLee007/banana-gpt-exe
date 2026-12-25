import type { ApiProfile } from '../types'
import type { ImagePost } from '../workbench/runtime/contracts'
import { isSiteUrl } from '../workbench/runtime/migrateCredentials'
import type { CallApiOptions, CallApiResult } from './imageApiShared'

export type NativeImage = {localId:string; accountId:string; signal:AbortSignal; allowPublicUpload?:boolean; origin?:{session:string;task:string;project:string}}

export const sunburstModels = [
  'gpt-image-2.5-sunburst', 'gpt-image-2.5-sunburst-official', 'gpt-image-2.5-sunburst-better',
  'gpt-image-2.5-sunburst-better-4K', 'gpt-image-2.6-sunburst', 'gpt-image-2.6-sunburst-official',
  'gpt-image-2.6-sunburst-better', 'gpt-image-2.6-sunburst-better-4K', 'gpt-image-2.6-sunburst-1k',
]

export function isWorkbenchGemini(model:string) {
  return ['gemini-3-pro-image-preview','nano-banana-2.1-L','gemini-nano-banana-3-offical','gemini-nano-banana-3'].includes(model)
}

export function isWorkbenchBananaImages(model:string) {
  return ['nano-banana-pro-official-t3','nano-banana-pro-better','nano-banana-2.1-T3',
    'nano-banana-2.1-better','nano-banana-pro','nano-banana-2.1-V'].includes(model)
}

export function canUseImageAccount(profile: ApiProfile) {
  return typeof window !== 'undefined' && !!window.workbench && !window.__AAP__?.baseUrl &&
    profile.id !== 'portal-managed' && profile.provider === 'openai' && profile.apiMode === 'images' &&
    isSiteUrl(profile.baseUrl) && (isWorkbenchGemini(profile.model) || isWorkbenchBananaImages(profile.model) ||
      (profile.id === 'workbench' && [...sunburstModels,'seedream-v5.5','seedream-5.5','Midjourney-全系列','Midjourney-v8.2-Fast'].includes(profile.model)) ||
      ['gpt-image-2','gpt-image-2-official','gpt-image-2-better','gpt-image-2-better-4K'].includes(profile.model))
}

export async function sendNativeImage(
  {localId, accountId, signal, origin}: NativeImage, body: FormData | Record<string,unknown>,
  onPartial?: CallApiOptions['onPartialImage'],
): Promise<CallApiResult> {
  const bridge = window.workbench
  if (!bridge || window.__AAP__?.baseUrl) throw Error('工作台连接不可用，未提交。')
  const job: ImagePost = {localId,accountId,fields:{}}
  if (origin) job.origin=origin
  if (body instanceof FormData) {
    job.files = []
    for (const [field,file] of body.entries()) {
      signal.throwIfAborted()
      if (typeof file === 'string') job.fields[field] = file
      else job.files.push({field,mime:file.type,bytes:new Uint8Array(await file.arrayBuffer())})
    }
  } else job.fields = body
  signal.throwIfAborted()
  const cancel = () => { void bridge.cancelImage(localId).catch(() => {}) }
  signal.addEventListener('abort',cancel,{once:true})
  try {
    let frame = await bridge.submitImage(job)
    if ('rejected' in frame) throw Error('HTTP ' + frame.rejected)
    if ('midjourneyId' in frame) throw Error('Unexpected task')
    if ('images' in frame) {
      signal.throwIfAborted()
      return { images: frame.images.map(({mime,b64}) => 'data:' + mime + ';base64,' + b64) }
    }
    while (frame.partial) {
      signal.throwIfAborted()
      onPartial?.({image:'data:image/png;base64,' + frame.b64, partialImageIndex:frame.index})
      frame = await bridge.nextImage(localId)
    }
    signal.throwIfAborted()
    const format = job.fields.output_format
    const mime = format === 'jpeg' || format === 'webp' ? `image/${format}` : 'image/png'
    return {images:[`data:${mime};base64,` + frame.b64]}
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (/^HTTP 4\d\d$/.test(message)) throw Error('本站拒绝图片请求（' + message + '），请检查账户、额度和参数。')
    if (/STALE_PROFILE|NO_CREDENTIAL|CREDENTIAL_UNAVAILABLE/.test(message)) throw Error('工作台账户已变更，未提交。请重新选择。')
    if (message.endsWith('BAD_REQUEST')) throw Error('本站生图参数或素材不受支持。')
    if (!signal.aborted) cancel()
    throw Error('图片请求中断或未收到有效图片，请先核对本站记录，避免重复扣费。')
  } finally { signal.removeEventListener('abort',cancel) }
}
