import { callImageApi } from '../../lib/api'
import { DEFAULT_SETTINGS } from '../../lib/apiProfiles'
import { getBananaSupportedSizeTiers, isNanoBanana3Model } from '../../lib/bananaModels'
import { getImage, storeImage } from '../../lib/db'
import { GEMINI_ASPECT_RATIOS, type GeminiImageSize } from '../../lib/geminiImageSizing'
import { getImageReferenceLimit } from '../../lib/midjourneyModels'
import { calculateImageSize } from '../../lib/size'
import { canvasToBlob, loadImage, validateMaskMatchesImage } from '../../lib/canvasImage'
import { ensureGalleryImageAsset } from '../../lib/videoAssetBridge'
import { DEFAULT_PARAMS, type ApiProfile } from '../../types'
import type { ImagePlan, ImageRun } from './imageHistory'
import type { CreationProps } from './types'

export const imageModels = ['gpt-image-2', 'gpt-image-2-official', 'gpt-image-2-better', 'gpt-image-2-better-4K',
  'gemini-3-pro-image-preview', 'gemini-nano-banana-3', 'gemini-nano-banana-3-offical', 'nano-banana-2.1-L',
  'nano-banana-pro', 'nano-banana-2.1-V', 'nano-banana-pro-official-t3', 'nano-banana-pro-better',
  'nano-banana-2.1-T3', 'nano-banana-2.1-better']
export const tiers = (model: string): readonly GeminiImageSize[] => isNanoBanana3Model(model)
  ? ['1K', '2K', '4K', '8K'] : getBananaSupportedSizeTiers(model)
export const gptImage = (model: string) => model.startsWith('gpt-image-2') && imageModels.includes(model)

export function safeImagePlan(raw: ImagePlan): ImagePlan {
  const { prompt, model, tier, ratio, count, quality = 'auto' } = raw
  if (!imageModels.includes(model) || !tiers(model).includes(tier) || !GEMINI_ASPECT_RATIOS.includes(ratio) ||
    ![1,2,3,4].includes(count) || typeof prompt !== 'string' || prompt.length > 65536 ||
    !['auto','low','medium','high'].includes(quality) || (!gptImage(model) && quality !== 'auto'))
    throw Error('请核对模型、提示词和生成参数。')
  return { prompt, model, tier, ratio, count, quality }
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

export async function bindImage({ session, project, task }: Scope, id: string) {
  const index = await ensureGalleryImageAsset(id, { source: 'generated' })
  if (!index) throw Error('素材已移除，请先在本机库恢复。')
  const preview = await window.workbench!.previewLocalAsset('images', id)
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

export async function createImages(scope: Scope, plan: ImagePlan, refs: string[], accountId: string, signal: AbortSignal,
  save: (run: ImageRun) => void, preview: (src: string) => void, maskDataUrl?: string) {
  const clean = safeImagePlan(plan)
  const { model, tier, ratio, count, prompt } = clean
  if (!prompt.trim() || refs.length > getImageReferenceLimit(model) ||
    (maskDataUrl && (!gptImage(model) || !refs.length || !maskDataUrl.startsWith('data:image/png;base64,'))))
    throw Error('请核对模型、提示词、参考图和生成参数。')
  if (maskDataUrl) await validateMaskMatchesImage(maskDataUrl, refs[0])
  const profile: ApiProfile = { id: 'workbench', name: '工作台账户', provider: 'openai', baseUrl: 'https://vip.aittco.com/v1',
    model, apiMode: 'images', apiKey: '', timeout: DEFAULT_SETTINGS.timeout, apiProxy: false, codexCli: false }
  const settings = { ...DEFAULT_SETTINGS, ...profile, activeProfileId: profile.id, customProviders: [], profiles: [profile] }
  const params = { ...DEFAULT_PARAMS, size: tier === '8K' ? 'auto' : calculateImageSize(tier, ratio) || 'auto',
    geminiAspectRatio: ratio, geminiImageSize: tier, n: 1, quality: clean.quality ?? 'auto' }
  const referenceIds = []
  for (const url of refs) {
    signal.throwIfAborted()
    referenceIds.push(await storeImage(url, 'upload', { archive: false, workbenchOnly: true }))
  }
  signal.throwIfAborted()
  const maskId = maskDataUrl ? await storeImage(maskDataUrl, 'mask', { archive: false, workbenchOnly: true }) : undefined
  signal.throwIfAborted()
  let row: ImageRun = { ...clean, maskId, createdAt: Date.now(), stepId: scope.launch?.stepId,
    id: crypto.randomUUID(), refs: referenceIds, outputs: [], completed: 0, status: 'running', unbound: [] }
  save(row)
  try {
    for (let index = 0; index < count; index++) {
      signal.throwIfAborted()
      const account = await imageAccount(scope).catch(() => null)
      if (!account || account.accountId !== accountId) throw Error('工作台账户已变更，请重新进入图片创作。')
      signal.throwIfAborted()
      const result = await callImageApi({ settings, sourceMode: 'gallery', prompt, params, inputImageDataUrls: refs, maskDataUrl,
        nativeImage: { localId: crypto.randomUUID(), accountId, signal }, onPartialImage: frame => preview(frame.image) })
      if (!result.images.length) throw Error('没有收到图片，请核对本站记录。')
      preview('')
      for (const url of result.images) {
        const id = await storeImage(url, 'generated', { archive: false, workbenchOnly: true })
        row = { ...row, outputs: [...row.outputs, id], unbound: [...new Set([...row.unbound, id])] }
        save(row)
        try {
          await bindImage(scope, id)
          row = { ...row, unbound: row.unbound.filter(item => item !== id) }
        } catch { /* Keep the original and allow local binding without rebilling. */ }
      }
      row = { ...row, completed: index + 1, status: index + 1 === count ? 'done' : 'running' }
      save(row)
    }
  } catch (error) {
    save({ ...row, status: signal.aborted ? 'cancelled' : 'failed' })
    throw error
  }
}
