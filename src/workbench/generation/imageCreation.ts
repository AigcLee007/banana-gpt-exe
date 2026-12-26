import { SEEDREAM_55_MODEL, SEEDREAM_55_VISIONARY_MODEL, SEEDREAM_55_RATIOS, SEEDREAM_55_SIZES, SEEDREAM_55_VISIONARY_SIZES, getSeedream55Size, isSeedream55FamilyModel, type Seedream55Size } from '../../lib/seedream55'
import { MIDJOURNEY_MODEL, MIDJOURNEY_FAST_MODEL, isMidjourneyModel, midjourneyVersionSelection, getMidjourneyVersionOptions } from '../../lib/midjourneyVersions'
import { MidjourneyTaskError } from '../../lib/midjourneyImageApi'
import { callImageApi } from '../../lib/api'
import { DEFAULT_SETTINGS } from '../../lib/apiProfiles'
import { getBananaQualityOptions, getBananaSupportedSizeTiers, isNanoBanana3Model } from '../../lib/bananaModels'
import { sunburstModels } from '../../lib/nativeImage'
import { getImage, storeImage } from '../../lib/db'
import { GEMINI_ASPECT_RATIOS } from '../../lib/geminiImageSizing'
import { getImageReferenceLimit, isMidjourneyRatio } from '../../lib/midjourneyModels'
import { calculateImageSize } from '../../lib/size'
import { canvasToBlob, loadImage, validateMaskMatchesImage } from '../../lib/canvasImage'
import { ensureGalleryImageAsset } from '../../lib/videoAssetBridge'
import { DEFAULT_PARAMS, type ApiProfile } from '../../types'
import type { ImagePlan, ImageRun } from './imageHistory'
import type { CreationProps } from './types'

export const imageModels = ['gpt-image-2', 'gpt-image-2-official', 'gpt-image-2-better', 'gpt-image-2-better-4K',
  ...sunburstModels, SEEDREAM_55_MODEL, SEEDREAM_55_VISIONARY_MODEL,
  'gemini-3-pro-image-preview', 'gemini-nano-banana-3', 'gemini-nano-banana-3-offical', 'nano-banana-2.1-L',
  'nano-banana-pro', 'nano-banana-2.1-V', 'nano-banana-pro-official-t3', 'nano-banana-pro-better',
  'nano-banana-2.1-T3', 'nano-banana-2.1-better',MIDJOURNEY_MODEL,MIDJOURNEY_FAST_MODEL]
export const tiers = (model: string): readonly ImagePlan['tier'][] => model === SEEDREAM_55_MODEL ? SEEDREAM_55_SIZES : model === SEEDREAM_55_VISIONARY_MODEL ? SEEDREAM_55_VISIONARY_SIZES : isMidjourneyModel(model)?['1K']:isNanoBanana3Model(model)
  ? ['1K', '2K', '4K', '8K'] : getBananaSupportedSizeTiers(model)
export const ratios = (model: string): readonly ImagePlan['ratio'][] => isSeedream55FamilyModel(model) ? SEEDREAM_55_RATIOS :
  GEMINI_ASPECT_RATIOS.filter(r => !isMidjourneyModel(model) || isMidjourneyRatio(r,model))
export const gptImage = (model: string) => model.startsWith('gpt-image-2') && imageModels.includes(model)
export const outputOptions = (model: string) => model === 'gpt-image-2.6-sunburst-1k'

export function safeImagePlan(raw: ImagePlan): ImagePlan {
  const { prompt, model, tier, ratio, count, quality = 'auto' } = raw
  const { thinking, googleSearch, transparent, layers, format, compression, complexity, moderation } = raw
  const version=raw.version
  if (isMidjourneyModel(model) ? (!isMidjourneyRatio(ratio,model) || prompt.length>32768 || !getMidjourneyVersionOptions(model).some(v=>v.value===(version??'mj:8.2'))) : version!==undefined) throw Error('请核对 Midjourney 参数。')
  if (!imageModels.includes(model) || !tiers(model).includes(tier) || !ratios(model).includes(ratio) ||
    ![1,2,3,4].includes(count) || typeof prompt !== 'string' || prompt.length > 65536 ||
    !getBananaQualityOptions(model).includes(quality) || (!gptImage(model) && quality !== 'auto') ||
    (!isNanoBanana3Model(model) && [thinking, googleSearch, transparent, layers].some(v => v !== undefined)) ||
    ![undefined,'LOW','MEDIUM','HIGH'].includes(thinking) || (tier === '8K' && layers) ||
    [googleSearch, transparent, layers].some(v => v !== undefined && typeof v !== 'boolean') ||
    (!outputOptions(model) && [format, compression, complexity, moderation].some(v => v !== undefined)) ||
    ![undefined,'png','jpeg','webp'].includes(format) || ![undefined,'auto','low'].includes(moderation) ||
    ![undefined,'auto','low','medium','high'].includes(complexity) ||
    (compression !== undefined && (!Number.isInteger(compression) || compression < 0 || compression > 100 ||
      (format !== 'jpeg' && format !== 'webp'))))
    throw Error('请核对模型、提示词和生成参数。')
  return { prompt, model, tier, ratio, count, version, quality, thinking, googleSearch, transparent, layers,
    format, compression, complexity, moderation }
}

export async function downloadSelection(ids: string[], format: string, quality: number, signal: AbortSignal) {
  const files: Record<string, Uint8Array> = {}
  let total = 0
  for (const [i,id] of ids.entries()) {
    signal.throwIfAborted()
    const src = await originalImage(id)
    let file: Blob
    if (format === 'original') file = imageFile(src)
    else {
      const image = await loadImage(src)
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      const ctx = canvas.getContext('2d')!
      if (format === 'jpeg') {
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
      }
      ctx.drawImage(image, 0, 0)
      file = await canvasToBlob(canvas, `image/${format}`, quality / 100)
      canvas.width = 0
    }
    if ((total += file.size) > 128 * 1024 ** 2) throw Error('批量下载超过 128 MB')
    files[`图片-${i + 1}.${file.type.slice(6)}`] = new Uint8Array(await file.arrayBuffer())
  }
  const { zipSync } = await import('fflate')
  signal.throwIfAborted()
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([new Uint8Array(zipSync(files, { level: 0 }))], { type: 'application/zip' }))
  a.download = '项目图片.zip'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}

type Scope = Pick<CreationProps, 'session' | 'project' | 'task' | 'launch'>
export async function imageAccount({ session, task }: Scope) {
  const account = await window.workbench!.imageAccount()
  await window.workbench!.listProjectAssets(session, task, 0)
  return account
}

export async function bindImage({ session, project, task }: Scope, id: string, output?:string) {
  const index = await ensureGalleryImageAsset(id, { source: 'generated' })
  if (!index) throw Error('素材已移除，请先在本机库恢复。')
  const preview = output ? {digest:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await imageFile(output).arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('')} : await window.workbench!.previewLocalAsset('images', id)
  if (!preview) throw Error('原图暂时不可用。')
  await window.workbench!.bindProjectAsset(session, task, project, 'images', id, preview.digest)
}

export async function originalImage(id: string) {
  const url = (await getImage(id))?.dataUrl
  if (!url || !/^data:image\/(png|jpeg|webp);base64,/.test(url)) throw Error('图片已移除或暂时不可用。')
  return url
}

export function imageFile(url: string) {
  const type = url.slice(5, url.indexOf(';'))
  const bytes = Uint8Array.from(atob(url.split(',')[1]), c => c.charCodeAt(0))
  return new File([bytes], `创作图片.${type.slice(6)}`, { type })
}

export async function prepareImage(scope: Scope, clean: ImagePlan, refs:string[], signal:AbortSignal, maskDataUrl?:string):Promise<ImageRun> {
  const referenceIds = []
  for (const url of refs) {
    signal.throwIfAborted()
    referenceIds.push(await storeImage(url, 'upload', { archive: false, workbenchOnly: true }))
  }
  signal.throwIfAborted()
  const maskId = maskDataUrl ? await storeImage(maskDataUrl, 'mask', { archive: false, workbenchOnly: true }) : undefined
  signal.throwIfAborted()
  return { ...clean, maskId, createdAt: Date.now(), stepId: scope.launch?.stepId,
    id: crypto.randomUUID(), refs: referenceIds, outputs: [], completed: 0, status: 'pending', unbound: [] }
}

export async function createImages(scope: Scope, plan: ImagePlan, refs: string[], accountId: string, signal: AbortSignal,
  save: (run: ImageRun) => void, preview: (src: string) => void, maskDataUrl?: string, pending?:ImageRun, allowPublicUpload=false, lookupOnly=false) {
  const clean = safeImagePlan(plan)
  const { model, tier, ratio, count, prompt } = clean
  if (!prompt.trim() || refs.length > getImageReferenceLimit(model) ||
    (maskDataUrl && (!gptImage(model) || !refs.length || !maskDataUrl.startsWith('data:image/png;base64,'))))
    throw Error('请核对模型、提示词、参考图和生成参数。')
  if (maskDataUrl) await validateMaskMatchesImage(maskDataUrl, refs[0])
  const profile: ApiProfile = { id: 'workbench', name: '工作台账户', provider: 'openai', baseUrl: 'https://vip.aittco.com/v1',
    model, apiMode: 'images', apiKey: '', timeout: DEFAULT_SETTINGS.timeout, apiProxy: false, codexCli: false }
  const settings = { ...DEFAULT_SETTINGS, ...profile, activeProfileId: profile.id, customProviders: [], profiles: [profile] }
  const params = { ...DEFAULT_PARAMS, ...(clean.version?midjourneyVersionSelection(clean.version):{}), seedreamResolution: model === SEEDREAM_55_VISIONARY_MODEL && (tier === '1K' || tier === '2K') ? tier : undefined,
    size: model === SEEDREAM_55_MODEL ? getSeedream55Size(tier as Seedream55Size, ratio) : isMidjourneyModel(model) || model === SEEDREAM_55_VISIONARY_MODEL ? ratio : tier === '8K' ? 'auto' : calculateImageSize(tier === '1.5K' ? '1K' : tier, ratio === 'auto' ? '1:1' : ratio) || 'auto',
    geminiAspectRatio: ratio === 'auto' ? undefined : ratio, geminiImageSize: tier === '1.5K' ? undefined : tier, n: 1, quality: clean.quality ?? 'auto',
    nanoBanana3ThinkingLevel: clean.thinking, nanoBanana3GoogleSearch: clean.googleSearch,
    nanoBanana3TransparentBackground: clean.transparent, nanoBanana3LayerDecomposition: clean.layers,
    output_format: clean.format ?? DEFAULT_PARAMS.output_format, output_compression: clean.compression ?? null,
    complexity: clean.complexity ?? 'auto', moderation: clean.moderation ?? 'auto' }
  const prepared = pending ?? await prepareImage(scope, clean, refs, signal, maskDataUrl)
  if (lookupOnly && (!prepared.remote || !isMidjourneyModel(model))) throw Error('请核对原任务编号。')
  let row: ImageRun = { ...prepared, submitting:false, status: 'running' }
  save(row)
  try {
    for (let index = row.completed; index < count; index++) {
      signal.throwIfAborted()
      const account = await (pending ? window.workbench!.imageAccount() : imageAccount(scope)).catch(() => null)
      if (!account || account.accountId !== accountId) throw Error('工作台账户已变更，请重新进入图片创作。')
      signal.throwIfAborted()
      if (typeof navigator !== 'undefined' && navigator.onLine === false) throw Error('本站连接已断开，剩余请求未提交。')
      // Persist before crossing the network boundary, even for the first item of a batch.
      if (!lookupOnly) { row={...row,submitting:true};save(row) }
      const result = await callImageApi({ settings, sourceMode: 'gallery', prompt, params, inputImageDataUrls: refs, maskDataUrl,
        resumeMidjourneyTaskId:lookupOnly?row.remote:undefined,
        onMidjourneyTaskEnqueued:async ({taskId})=>{row={...row,remote:taskId,submitting:false};save(row)},
        nativeImage: { allowPublicUpload, localId: crypto.randomUUID(), accountId, signal, origin:pending ? {session:scope.session,task:scope.task,project:scope.project} : undefined }, onPartialImage: frame => preview(frame.image) })
      if (!result.images.length) throw Error('没有收到图片，请核对本站记录。')
      preview('')
      for (const url of result.images) {
        const id = await storeImage(url, 'generated', { archive: false, workbenchOnly: true })
        row = { ...row, outputs: [...row.outputs, id], unbound: [...new Set([...row.unbound, id])] }
        save(row)
        try {
          await bindImage(scope, id, pending ? url : undefined)
          row = { ...row, unbound: row.unbound.filter(item => item !== id) }
        } catch { /* Keep the original and allow local binding without rebilling. */ }
      }
      row = { ...row, remote:undefined, submitting:false, completed: index + 1, status: index + 1 === count ? 'done' : lookupOnly?'pending':'running' }
      save(row)
      if(lookupOnly) break
    }
  } catch (error) {
    save({ ...row, remote:error instanceof MidjourneyTaskError?undefined:row.remote, status: signal.aborted ? 'cancelled' : 'failed' })
    throw error
  }
}
