import type { TaskParams } from '../types'

export const SEEDREAM_55_MODEL = 'seedream-v5.5'
export const SEEDREAM_55_VISIONARY_MODEL = 'seedream-5.5'
export const SEEDREAM_55_VISIONARY_SIZES = ['1K', '2K'] as const
export class Seedream55VisionaryTimeoutError extends Error {
  constructor(status?: number) {
    super(`特价线路等待结果超时，请先在 New API 查询原任务，避免重复生成和扣费${status ? `（HTTP ${status}）` : ''}`)
    this.name = 'Seedream55VisionaryTimeoutError'
  }
}
export const SEEDREAM_55_SIZES = ['1K', '1.5K', '2K'] as const
export type Seedream55Size = typeof SEEDREAM_55_SIZES[number]
export const SEEDREAM_55_RATIOS = ['auto', '1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '21:9'] as const
const RESOLUTION_EDGE: Record<Seedream55Size, number> = { '1K': 1024, '1.5K': 1536, '2K': 2048 }
// Seedream 5.5 explicit dimensions use pixel area and aspect-ratio limits.
// https://docs.byteplus.com/en/docs/ModelArk/seedream-5-5
function parseSeedream55Pixels(size: string) {
  const match = /^([1-9]\d{0,4})x([1-9]\d{0,4})$/.exec(size)
  if (!match) return null
  const width = Number(match[1]), height = Number(match[2])
  const area = width * height, ratio = width / height
  return area >= 921_600 && area <= 4_624_220 && ratio >= 1 / 16 && ratio <= 16 ? { width, height, area, ratio } : null
}

export function getSeedream55Size(resolution: Seedream55Size, ratio: string): string {
  if (ratio === 'auto') return resolution
  const match = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(ratio)
  const aspect = match ? Number(match[1]) / Number(match[2]) : NaN
  if (!Number.isFinite(aspect) || aspect < 1 / 16 || aspect > 16) throw new Error('Seedream 5.5 图片比例无效')
  const edge = RESOLUTION_EDGE[resolution]
  const width = Math.round(edge * Math.sqrt(aspect) / 16) * 16
  const height = Math.round(edge / Math.sqrt(aspect) / 16) * 16
  const size = `${width}x${height}`
  if (!parseSeedream55Pixels(size)) throw new Error('Seedream 5.5 图片尺寸超出支持范围')
  return size
}

export function getSeedream55SizeSelection(size: string): { resolution: Seedream55Size; ratio: string } {
  const pixels = parseSeedream55Pixels(size)
  if (!pixels) return { resolution: SEEDREAM_55_SIZES.includes(size as Seedream55Size) ? size as Seedream55Size : '2K', ratio: 'auto' }
  const resolution = SEEDREAM_55_SIZES.reduce((best, tier) => Math.abs(pixels.area - RESOLUTION_EDGE[tier] ** 2) < Math.abs(pixels.area - RESOLUTION_EDGE[best] ** 2) ? tier : best)
  const ratio = SEEDREAM_55_RATIOS.find(ratio => {
    if (ratio === 'auto') return false
    const [width, height] = ratio.split(':').map(Number)
    return Math.abs(pixels.ratio / (width / height) - 1) < 0.015
  }) ?? `${pixels.width}:${pixels.height}`
  return { resolution, ratio }
}
// Confirmed site credit prices; configured separately for each line.
export const SEEDREAM_55_OUTPUT_CREDITS_BY_SIZE: Record<Seedream55Size, number> = { '1K': 4.5, '1.5K': 5, '2K': 6.2 }
export const SEEDREAM_55_OUTPUT_CREDITS = SEEDREAM_55_OUTPUT_CREDITS_BY_SIZE['2K']
export const SEEDREAM_55_REFERENCE_CREDITS = 0.6
export const SEEDREAM_55_VISIONARY_OUTPUT_CREDITS = 3.75

export function getSeedream55OutputCredits(size = '2K'): number {
  return SEEDREAM_55_OUTPUT_CREDITS_BY_SIZE[getSeedream55SizeSelection(size).resolution]
}

export function isSeedream55Model(model: string): boolean {
  return model === SEEDREAM_55_MODEL
}

export function isSeedream55VisionaryModel(model: string): boolean {
  return model === SEEDREAM_55_VISIONARY_MODEL
}

export function isSeedream55FamilyModel(model: string): boolean {
  return isSeedream55Model(model) || isSeedream55VisionaryModel(model)
}

export function getSeedream55LineSizeSelection(model: string, params: TaskParams) {
  const detected = getSeedream55SizeSelection(params.size)
  if (!isSeedream55VisionaryModel(model)) {
    return params.seedreamResolution && SEEDREAM_55_RATIOS.some(ratio => ratio === params.size)
      ? { resolution: params.seedreamResolution, ratio: params.size } : detected
  }
  const ratio = [params.size, params.geminiAspectRatio, detected.ratio].find(value => SEEDREAM_55_RATIOS.some(ratio => ratio === value)) ?? 'auto'
  const resolution = params.seedreamResolution ?? params.geminiImageSize ?? detected.resolution
  return { ratio, resolution: resolution === '1K' ? '1K' as const : '2K' as const }
}

export function buildSeedream55VisionaryRequest(prompt: string, params: TaskParams, references: string[], base64 = false) {
  if (!prompt.trim() || prompt.length > 32768) throw new Error('特价线路提示词须为 1–32768 个字符')
  const resolution = params.seedreamResolution ?? '2K'
  if (!SEEDREAM_55_VISIONARY_SIZES.some(size => size === resolution)) throw new Error('特价线路仅支持 1K、2K 清晰度，不支持 1.5K 或 4K')
  if (!SEEDREAM_55_RATIOS.some(ratio => ratio === params.size)) throw new Error('特价线路 size 须为支持的画幅比例，不能使用像素尺寸')
  if (references.length > 9) throw new Error('特价线路最多支持 9 张参考图')
  const maxBytes = 20 * 1024 * 1024
  for (const reference of references) {
    if (/^https:\/\//i.test(reference)) {
      try {
        const url = new URL(reference)
        if (url.hostname && !url.username && !url.password && !/[\s\\<>"\u0000-\u001f\u007f]/.test(reference)) continue
      } catch { /* Use the common validation message below. */ }
    } else {
      const comma = reference.indexOf(',')
      const payloadLength = reference.length - comma - 1
      const padding = reference.endsWith('==') ? 2 : reference.endsWith('=') ? 1 : 0
      if (/^data:image\/(png|jpe?g|webp);base64,$/i.test(reference.slice(0, comma + 1)) && payloadLength % 4 === 0) {
        const bytes = payloadLength / 4 * 3 - padding
        if (bytes > maxBytes) throw new Error('特价线路单张参考图不能超过 20 MiB（Base64 解码后）')
        if (bytes > 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(reference.slice(comma + 1))) continue
      }
    }
    throw new Error('特价线路参考图须为 HTTPS 地址或 PNG/JPEG/WebP Base64 Data URI')
  }
  return {
    model: SEEDREAM_55_VISIONARY_MODEL,
    prompt: prompt.trim(),
    resolution,
    size: params.size,
    quality: 'auto',
    n: 1,
    ...(references.length ? { images: [...references] } : {}),
    ...(base64 ? { response_format: 'b64_json' } : {}),
  }
}

export function normalizeSeedream55Size(size: string): string {
  return SEEDREAM_55_SIZES.includes(size as Seedream55Size) || parseSeedream55Pixels(size) ? size : '2K'
}

export function estimateSeedream55Credits(referenceCount: number, outputCount: number, size = '2K'): number {
  return Number(((getSeedream55OutputCredits(size) + referenceCount * SEEDREAM_55_REFERENCE_CREDITS) * outputCount).toFixed(3))
}

export function buildSeedream55Request(prompt: string, size: string, references: string[], base64: boolean) {
  if (!prompt.trim()) throw new Error('请输入提示词')
  if (!SEEDREAM_55_SIZES.includes(size as Seedream55Size) && !parseSeedream55Pixels(size)) throw new Error('Seedream 5.5 图片尺寸须为 1K、1.5K、2K 或合法宽高像素')
  if (references.length > 10) throw new Error('Seedream 5.5 最多支持 10 张参考图')
  for (const reference of references) {
    if (/^data:image\/(png|jpe?g|webp|gif|bmp|tiff);base64,[a-z0-9+/=\s]+$/i.test(reference)) continue
    try {
      const url = new URL(reference)
      if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) continue
    } catch { /* Report a consistent reference validation error below. */ }
    throw new Error('参考图须为图片 data URL 或 HTTP(S) 图片 URL')
  }
  return {
    model: SEEDREAM_55_MODEL,
    prompt: prompt.trim(),
    size,
    n: 1,
    ...(references.length ? { image: [...references] } : {}),
    ...(base64 ? { response_format: 'b64_json' } : {}),
  }
}
