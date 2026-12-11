import { SIZE_TIERS, type SizeTier } from './size'
import { imageLineCatalog } from './imageLineCatalog'
import { getCatalogLine, getCatalogModelOrder, isCatalogModelVisible, type CatalogScope } from './imageModelCatalog'
import type { GeminiImageSize } from './geminiImageSizing'
import { MIDJOURNEY_MODEL, MIDJOURNEY_FAST_MODEL, migrateMidjourneyModel } from './midjourneyVersions'
import { SEEDREAM_55_MODEL, SEEDREAM_55_VISIONARY_MODEL, SEEDREAM_55_OUTPUT_CREDITS, SEEDREAM_55_REFERENCE_CREDITS, SEEDREAM_55_VISIONARY_OUTPUT_CREDITS, getSeedream55OutputCredits, type Seedream55Size } from './seedream55'

export type ImageModelPriceSize = SizeTier | Seedream55Size | '8K'

export type BananaModelRoute = 'gemini-native' | 'banana-t3-images' | 'visionary-images' | 'openai-images' | 'openai-responses' | 'midjourney' | 'seedream-images' | 'seedream-visionary-images'
export type BananaQuality = 'auto' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'

export const CREDITS_PER_YUAN = 12.5
export const OFFICIAL_T3_MODEL = 'nano-banana-pro-official-t3'

export interface BananaGalleryModel {
  displayName: string
  model: string
  familyId?: string
  familyLabel?: string
  lineLabel?: string
  lineShortLabel?: string
  isBackupLine?: boolean
  capabilities?: readonly string[]
  providerRoute: BananaModelRoute
  supportsReferenceImages: boolean
  supportedSizeTiers?: readonly SizeTier[]
  supportsOutputOptions?: boolean
  qualityOptions?: readonly BananaQuality[]
  pricePerImageYuan?: number
  pricePerImageCredits?: number
  groupPrice?: { credits: number; imageCount: number }
  pricePerTaskCredits?: number
  sizes?: Partial<Record<SizeTier | '8K', { requestModel: string; credits?: number }>>
}

export const AGENT_TEXT_MODELS = [
  { model: 'gpt-6-astra', label: 'GPT-6-astra' },
  { model: 'gpt-6.1-sol', label: 'GPT-6.1-sol' },
] as const

export type AgentTextModel = typeof AGENT_TEXT_MODELS[number]['model']
export const AGENT_FIXED_MODEL: AgentTextModel = AGENT_TEXT_MODELS[0].model

const CATALOG_FAMILY_LABELS = {
  'nano-banana-pro': 'Nano Banana Pro',
  'nano-banana-2.1': 'Nano Banana 2.1',
  'nano-banana-3': 'Nano Banana 3',
}

const CATALOG_LINES = imageLineCatalog.lines.map(line => {
  const familyLabel = CATALOG_FAMILY_LABELS[line.familyId]
  return {
    ...line,
    displayName: `${familyLabel}（${line.lineLabel}）`,
    familyLabel,
    supportsReferenceImages: true,
    capabilities: line.familyId === 'nano-banana-3'
      ? ['1K / 2K / 4K / 8K', '网页搜索', '透明背景', '推理强度调节', '多图层分层']
      : ['1K / 2K / 4K'],
  }
})

const SUNBURST_4K_MODEL = 'gpt-image-2.6-sunburst-better-4K'

const SUNBURST_LINE_DEFAULTS = {
  familyId: 'gpt-image-2.6-sunburst',
  familyLabel: 'GPT-Image-2.6 Sunburst',
  providerRoute: 'openai-images',
  supportsReferenceImages: true,
  qualityOptions: ['auto', 'low', 'medium', 'high', 'xhigh', 'max'],
} as const

const SUNBURST_25_OFFICIAL_MODEL = 'gpt-image-2.5-sunburst-official'
const GPT_IMAGE_2_BETTER_MODEL = 'gpt-image-2-better'

const SUNBURST_25_LINE_DEFAULTS = {
  familyId: 'gpt-image-2.5-sunburst',
  familyLabel: 'GPT-Image-2.5 Sunburst',
  providerRoute: 'openai-images',
  supportsReferenceImages: true,
  supportedSizeTiers: SIZE_TIERS,
} as const

const GPT_IMAGE_2_LINE_DEFAULTS = {
  familyId: 'gpt-image-2',
  familyLabel: 'GPT-Image-2',
  providerRoute: 'openai-images',
  supportsReferenceImages: true,
  supportedSizeTiers: SIZE_TIERS,
} as const

export const BANANA_MODEL_REGISTRY = [
  ...CATALOG_LINES,
  {
    ...SUNBURST_LINE_DEFAULTS,
    displayName: 'GPT-Image-2.6 Sunburst（官转线路）',
    model: 'gpt-image-2.6-sunburst-official',
    lineLabel: '官转线路',
    lineShortLabel: '官转',
    supportedSizeTiers: SIZE_TIERS,
    pricePerImageCredits: 10,
  },
  {
    ...SUNBURST_LINE_DEFAULTS,
    displayName: 'GPT-Image-2.6 Sunburst（稳定优质）',
    model: 'gpt-image-2.6-sunburst-better',
    lineLabel: '稳定优质',
    lineShortLabel: '稳定优质',
    supportedSizeTiers: SIZE_TIERS,
    pricePerImageCredits: 3.75,
  },
  {
    ...SUNBURST_LINE_DEFAULTS,
    displayName: 'GPT-Image-2.6 Sunburst（4K专线）',
    model: SUNBURST_4K_MODEL,
    lineLabel: '4K专线',
    lineShortLabel: '4K专线',
    capabilities: ['仅 4K'],
    supportedSizeTiers: ['4K'],
    pricePerImageCredits: 5,
  },
  {
    ...SUNBURST_LINE_DEFAULTS,
    displayName: 'GPT-Image-2.6 Sunburst',
    model: 'gpt-image-2.6-sunburst',
    pricePerImageCredits: 3.7,
    lineLabel: '特价线路',
    lineShortLabel: '特价',
    capabilities: ['支持 Max'],
    supportedSizeTiers: SIZE_TIERS,
  },
  {
    ...SUNBURST_LINE_DEFAULTS,
    displayName: 'GPT-Image-2.6 Sunburst（1K动图线路）',
    model: 'gpt-image-2.6-sunburst-1k',
    pricePerImageCredits: 1.5,
    lineLabel: '1K动图线路',
    lineShortLabel: '1K动图',
    capabilities: ['仅 1K', 'GIF / SVG', '复杂度'],
    supportedSizeTiers: ['1K'],
    supportsOutputOptions: true,
  },
  {
    displayName: 'Midjourney 全系列',
    model: MIDJOURNEY_MODEL,
    // User-confirmed price for one task group, independent of returned image count.
    pricePerTaskCredits: 12,
    pricePerImageCredits: 3,
    familyId: 'midjourney-v82',
    familyLabel: 'Midjourney 全系列',
    lineLabel: '全系列',
    lineShortLabel: '全系列',
    capabilities: ['12 个版本', '5 张参考图', '一次通常 4 张'],
    providerRoute: 'midjourney',
    supportsReferenceImages: true,
  },
  {
    displayName: 'Midjourney 全系列（官转特价线路）',
    model: MIDJOURNEY_FAST_MODEL,
    familyId: 'midjourney-v82',
    familyLabel: 'Midjourney 全系列',
    lineLabel: '官转特价线路',
    lineShortLabel: '官转特价',
    pricePerTaskCredits: 8,
    pricePerImageCredits: 2,
    capabilities: ['固定 Midjourney 8.2', '5 张参考图', '一次通常 4 张'],
    providerRoute: 'midjourney',
    supportsReferenceImages: true,
  },
  {
    displayName: 'GPT-Image-2.6 Flare',
    model: 'gpt-image-2.6-flare',
    pricePerImageCredits: 3.7,
    familyId: 'gpt-image-2.6-flare',
    familyLabel: 'GPT-Image-2.6 Flare',
    lineLabel: '优质特价线路',
    lineShortLabel: '优质特价',
    capabilities: ['支持 Max'],
    providerRoute: 'openai-images',
    supportsReferenceImages: true,
    supportedSizeTiers: SIZE_TIERS,
    qualityOptions: ['auto', 'low', 'medium', 'high', 'xhigh', 'max'],
  },
  {
    displayName: 'GPT-Image-2.6 Flare（1K动图线路）',
    model: 'gpt-image-2.6-flare-1k',
    pricePerImageCredits: 1.5,
    familyId: 'gpt-image-2.6-flare',
    familyLabel: 'GPT-Image-2.6 Flare',
    lineLabel: '1K动图线路',
    lineShortLabel: '1K动图',
    capabilities: ['仅 1K', 'GIF / SVG', '复杂度'],
    providerRoute: 'openai-images',
    supportsReferenceImages: true,
    supportedSizeTiers: ['1K'],
    supportsOutputOptions: true,
    qualityOptions: ['auto', 'low', 'medium', 'high', 'xhigh', 'max'],
  },
  {
    ...SUNBURST_25_LINE_DEFAULTS,
    displayName: 'GPT-Image-2.5 Sunburst（官转线路）',
    model: SUNBURST_25_OFFICIAL_MODEL,
    lineLabel: '官转线路',
    lineShortLabel: '官转',
    capabilities: ['支持 Max'],
    qualityOptions: ['auto', 'low', 'medium', 'high', 'xhigh', 'max'],
    pricePerImageCredits: 10,
  },
  {
    ...SUNBURST_25_LINE_DEFAULTS,
    displayName: 'GPT-Image-2.5 Sunburst（稳定优质）',
    model: 'gpt-image-2.5-sunburst-better',
    lineLabel: '稳定优质',
    lineShortLabel: '稳定优质',
    pricePerImageCredits: 3.75,
  },
  {
    ...SUNBURST_25_LINE_DEFAULTS,
    displayName: 'GPT-Image-2.5 Sunburst（4K专线）',
    model: 'gpt-image-2.5-sunburst-better-4K',
    lineLabel: '4K专线',
    lineShortLabel: '4K专线',
    capabilities: ['仅 4K'],
    supportedSizeTiers: ['4K'],
    pricePerImageCredits: 5,
  },
  {
    ...SUNBURST_25_LINE_DEFAULTS,
    displayName: 'GPT-Image-2.5 Sunburst',
    model: 'gpt-image-2.5-sunburst',
    lineLabel: '特价线路',
    lineShortLabel: '特价',
    pricePerImageCredits: 3.7,
  },
  {
    ...GPT_IMAGE_2_LINE_DEFAULTS,
    displayName: 'GPT-Image-2（官转线路）',
    model: 'gpt-image-2-official',
    lineLabel: '官转线路',
    lineShortLabel: '官转',
    capabilities: ['高质量 4K'],
    pricePerImageCredits: 10,
  },
  {
    ...GPT_IMAGE_2_LINE_DEFAULTS,
    displayName: 'GPT-Image-2（稳定优质）',
    model: GPT_IMAGE_2_BETTER_MODEL,
    lineLabel: '稳定优质',
    lineShortLabel: '稳定优质',
    pricePerImageCredits: 3.75,
  },
  {
    ...GPT_IMAGE_2_LINE_DEFAULTS,
    displayName: 'GPT-Image-2（4K专线）',
    model: 'gpt-image-2-better-4K',
    lineLabel: '4K专线',
    lineShortLabel: '4K专线',
    capabilities: ['仅 4K'],
    supportedSizeTiers: ['4K'],
    pricePerImageCredits: 5,
  },
  {
    ...GPT_IMAGE_2_LINE_DEFAULTS,
    displayName: 'GPT-Image-2（特价线路）',
    model: 'gpt-image-2',
    lineLabel: '特价线路',
    lineShortLabel: '特价',
    capabilities: ['支持 4K'],
    pricePerImageCredits: 3.7,
  },
  {
    displayName: 'GPT-Image-2.5 Flare',
    model: 'gpt-image-2.5-flare',
    familyId: 'gpt-image-2.5-flare',
    familyLabel: 'GPT-Image-2.5 Flare',
    lineLabel: '标准线路',
    lineShortLabel: '标准',
    providerRoute: 'openai-images',
    supportsReferenceImages: true,
    supportedSizeTiers: SIZE_TIERS,
    pricePerImageYuan: 0.3,
  },
  {
    // Legacy metadata remains available for historical records, but this model is retired below.
    displayName: 'Seedream 5 Pro (1K/2K)',
    model: 'seedream-5-pro',
    familyId: 'seedream-5-pro',
    familyLabel: 'Seedream 5 Pro',
    lineLabel: '标准线路',
    lineShortLabel: '标准',
    capabilities: ['1K / 2K'],
    providerRoute: 'openai-images',
    supportsReferenceImages: true,
    supportedSizeTiers: ['1K', '2K'],
    pricePerImageYuan: 0.25,
  },
  {
    displayName: 'Seedream 5.5',
    model: SEEDREAM_55_MODEL,
    familyId: SEEDREAM_55_MODEL,
    familyLabel: 'Seedream 5.5',
    lineLabel: '官转线路',
    lineShortLabel: '官转',
    capabilities: ['1K / 1.5K / 2K', '支持画幅比例', '最多 10 张参考图', '按清晰度计费'],
    providerRoute: 'seedream-images',
    supportsReferenceImages: true,
    supportedSizeTiers: ['1K', '2K'],
    qualityOptions: ['auto'],
    pricePerImageCredits: SEEDREAM_55_OUTPUT_CREDITS,
  },
  {
    displayName: 'Seedream 5.5（特价线路）',
    model: SEEDREAM_55_VISIONARY_MODEL,
    familyId: SEEDREAM_55_MODEL,
    familyLabel: 'Seedream 5.5',
    lineLabel: '特价线路',
    lineShortLabel: '特价',
    capabilities: ['1K / 2K', '不支持 1.5K', '最多 9 张参考图', '不支持遮罩'],
    providerRoute: 'seedream-visionary-images',
    supportsReferenceImages: true,
    supportedSizeTiers: ['1K', '2K'],
    qualityOptions: ['auto'],
    pricePerImageCredits: SEEDREAM_55_VISIONARY_OUTPUT_CREDITS,
  },
  {
    displayName: 'Nano Banana 2',
    model: 'gemini-3.1-flash-image-preview',
    familyId: 'nano-banana-2',
    familyLabel: 'Nano Banana 2',
    lineLabel: '标准线路',
    lineShortLabel: '标准',
    providerRoute: 'gemini-native',
    supportsReferenceImages: true,
    pricePerImageYuan: 0.2,
  },
  {
    displayName: 'Nano Banana 2 Lite',
    model: 'gemini-3.1-flash-lite-image',
    familyId: 'nano-banana-2-lite',
    familyLabel: 'Nano Banana 2 Lite',
    lineLabel: '标准线路',
    lineShortLabel: '标准',
    providerRoute: 'gemini-native',
    supportsReferenceImages: true,
    pricePerImageYuan: 0.1,
  },
  {
    displayName: 'GPT-Image-2（Agent线路）',
    model: 'gpt-5.5',
    providerRoute: 'openai-responses',
    supportsReferenceImages: true,
  },
] as const satisfies readonly BananaGalleryModel[]

export const DEFAULT_GALLERY_MODEL = 'gemini-3-pro-image-preview'

const RETIRED_IMAGE_MODEL_REPLACEMENTS = new Map([
  ['seedream-5-pro', SEEDREAM_55_MODEL],
  ['gemini-3.1-flash-image-preview', DEFAULT_GALLERY_MODEL],
  ['gemini-3.1-flash-lite-image', DEFAULT_GALLERY_MODEL],
  ['gpt-image-2.5-flare', 'gpt-image-2.5-sunburst'],
  ['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst'],
  ['gpt-image-2.6-flare-1k', 'gpt-image-2.6-sunburst-1k'],
])

function withCatalogPresentation(entry: BananaGalleryModel): BananaGalleryModel {
  const configured = getCatalogLine(entry.model)
  if (configured && configured.family.label === entry.familyLabel && configured.line.label === entry.lineLabel
    && configured.line.shortLabel === entry.lineShortLabel) return entry
  return configured ? { ...entry, familyLabel: configured.family.label,
    lineLabel: configured.line.label, lineShortLabel: configured.line.shortLabel,
    displayName: `${configured.family.label}（${configured.line.label}）` } : entry
}

// All supported lines remain available for historical tasks, including hidden lines.
export const BANANA_SELECTABLE_MODELS: BananaGalleryModel[] = BANANA_MODEL_REGISTRY.filter((item) =>
  item.model !== 'gpt-5.5' && !RETIRED_IMAGE_MODEL_REPLACEMENTS.has(item.model),
).map(withCatalogPresentation).sort((a, b) => getCatalogModelOrder(a.model) - getCatalogModelOrder(b.model))

export const BANANA_GALLERY_MODELS = BANANA_SELECTABLE_MODELS.filter(item => isCatalogModelVisible(item.model, 'gallery'))
export const BANANA_AGENT_MODELS = BANANA_SELECTABLE_MODELS.filter(item => isCatalogModelVisible(item.model, 'agent'))

export function getVisibleImageModel(model: string, scope: CatalogScope): string {
  const normalized = normalizeBananaModelId(model)
  const models = scope === 'agent' ? BANANA_AGENT_MODELS : BANANA_GALLERY_MODELS
  if (models.some(item => item.model === normalized)) return normalized
  const family = getBananaModelById(normalized)?.familyId
  return models.find(item => family && item.familyId === family)?.model
    ?? models.find(item => item.model === DEFAULT_GALLERY_MODEL)?.model ?? models[0].model
}

function normalizeModelLookupKey(value: string): string {
  return value.trim().toLowerCase().replace(/[_\s-]+/g, '').replace(/[()（）]+/g, '')
}

export function normalizeBananaModelId(model: string): string {
  const trimmed = model.trim()
  if (!trimmed) return trimmed
  if (migrateMidjourneyModel(model) !== model) return MIDJOURNEY_MODEL

  const byId = BANANA_MODEL_REGISTRY.find((item) => item.model === trimmed)
  if (byId) return byId.model

  const lookup = normalizeModelLookupKey(trimmed)
  const byDisplayName = BANANA_MODEL_REGISTRY.find((item) => normalizeModelLookupKey(item.displayName) === lookup)
  if (byDisplayName) return byDisplayName.model

  if (lookup === 'nanobananapro' || lookup === 'nanobananapro优惠线路') return DEFAULT_GALLERY_MODEL
  if (lookup === 'nanobananapro备选' || lookup === 'nanobananapro备用线路') return 'nano-banana-pro'
  if (lookup === 'nanobananapro官方t3' || lookup === 'nanobananaproofficialt3' || lookup === 'nanobananaprot3') return OFFICIAL_T3_MODEL
  if (lookup === 'nanobanana2') return 'gemini-3.1-flash-image-preview'
  if (trimmed === 'gpt-image-2.6-sunburstbetter-4K') return SUNBURST_4K_MODEL
  if (lookup === 'gptimage2.5sunburst官渠支持max' || lookup === 'gptimage2.5sunburst官渠，支持max') return SUNBURST_25_OFFICIAL_MODEL
  if (lookup === 'gptimage2' || lookup === 'gptimage24k线路') return 'gpt-image-2'
  if (lookup === 'gptimage2官转线路，支持高质量4k') return 'gpt-image-2-official'
  if (lookup === 'gptimage2备用' || lookup === 'gptimage2high' || lookup === 'gptimage2svip') return GPT_IMAGE_2_BETTER_MODEL
  if (lookup === 'gptimage2agent线路' || lookup === 'gptimage2vip' || lookup === 'gpt55') return 'gpt-5.5'

  return trimmed
}

export function getBananaModelById(model: string): BananaGalleryModel | undefined {
  const normalized = normalizeBananaModelId(model)
  const entry = BANANA_MODEL_REGISTRY.find((item) => item.model === normalized)
  return entry ? withCatalogPresentation(entry) : undefined
}

export function isNanoBanana3Model(model: string): boolean {
  return getBananaModelById(model)?.familyId === 'nano-banana-3'
}

export function getGeminiPluginPrefix(model: string): string | undefined {
  const normalized = normalizeBananaModelId(model)
  return imageLineCatalog.lines.find(line => line.model === normalized)?.geminiPluginPrefix
}

export function getRetiredImageModelReplacement(model: string): string | undefined {
  return RETIRED_IMAGE_MODEL_REPLACEMENTS.get(normalizeBananaModelId(model.trim().replace(/^openai\//, '')))
}

export function getBananaRequestModel(model: string, imageSize: SizeTier | GeminiImageSize): string {
  return getBananaModelById(model)?.sizes?.[imageSize]?.requestModel ?? model
}

export function getBananaModelCreditsPerImage(model: string, imageSize: ImageModelPriceSize = '2K'): number | undefined {
  const entry = getBananaModelById(model)
  if (entry?.providerRoute === 'seedream-images') return getSeedream55OutputCredits(imageSize)
  const tier = imageSize === '1.5K' ? '2K' : imageSize
  const configured = entry?.sizes?.[tier]?.credits
  if (configured !== undefined) return configured
  if (entry?.groupPrice) return entry.groupPrice.credits / entry.groupPrice.imageCount
  if (entry?.pricePerImageCredits !== undefined) return entry.pricePerImageCredits
  const yuan = entry?.pricePerImageYuan
  return yuan === undefined ? undefined : Number((yuan * CREDITS_PER_YUAN).toFixed(3))
}

export function formatBananaModelCredits(credits: number): string {
  return (Math.trunc(credits * 10) / 10).toFixed(1)
}

export function getBananaModelCreditLabel(model: string, imageSize: ImageModelPriceSize = '2K'): string {
  const entry = getBananaModelById(model)
  if (entry?.providerRoute === 'seedream-images') return `${getSeedream55OutputCredits(imageSize)} 💎/图 + ${SEEDREAM_55_REFERENCE_CREDITS} 💎/参考图`
  if (entry?.providerRoute === 'seedream-visionary-images') return `${SEEDREAM_55_VISIONARY_OUTPUT_CREDITS} 💎/图`
  if (entry?.providerRoute === 'midjourney') {
    if (entry.pricePerTaskCredits === undefined) return '价格待配置'
    const perImage = entry.pricePerImageCredits === undefined ? '' : `${entry.pricePerImageCredits} 💎/图，`
    return `${perImage}${entry.pricePerTaskCredits} 💎/组`
  }
  const group = entry?.groupPrice
  if (group) return `${group.credits} 💎 / 组`
  const tier = imageSize === '1.5K' ? '2K' : imageSize
  const configured = entry?.sizes?.[tier]?.credits ?? entry?.pricePerImageCredits
  if (configured !== undefined) {
    const exact = Number.isInteger(configured) ? configured.toFixed(1) : String(configured)
    return `${exact} 💎`
  }
  const credits = getBananaModelCreditsPerImage(model, imageSize)
  return credits === undefined ? '价格待配置' : `${formatBananaModelCredits(credits)} 💎`
}

export function getBananaSupportedSizeTiers(model: string): readonly SizeTier[] {
  return getBananaModelById(model)?.supportedSizeTiers ?? SIZE_TIERS
}

export function is4KOnlyImageModel(model: string): boolean {
  const tiers = getBananaSupportedSizeTiers(model)
  return tiers.length === 1 && tiers[0] === '4K'
}

export function getBananaQualityOptions(model: string): readonly BananaQuality[] {
  return getBananaModelById(model)?.qualityOptions ?? ['auto', 'low', 'medium', 'high']
}

export function getBananaMaxSizeTier(model: string): SizeTier {
  const tiers = getBananaSupportedSizeTiers(model)
  if (tiers.includes('4K')) return '4K'
  if (tiers.includes('2K')) return '2K'
  return '1K'
}

export function getBananaModelByDisplayName(displayName: string): BananaGalleryModel | undefined {
  const model = normalizeBananaModelId(displayName)
  return BANANA_GALLERY_MODELS.find((item) => item.model === model)
}

export function getBananaModelRoute(model: string): BananaModelRoute | undefined {
  if (model === AGENT_FIXED_MODEL) return 'openai-responses'
  return getBananaModelById(model)?.providerRoute
}

export function getActiveBananaModelForMode(
  appMode: 'gallery' | 'agent',
  galleryModel: string,
  agentImageModel: string,
): string {
  return appMode === 'agent' ? agentImageModel : galleryModel
}

export function getActiveBananaModelRouteForMode(
  appMode: 'gallery' | 'agent',
  galleryModel: string,
  agentImageModel: string,
): BananaModelRoute | undefined {
  return getBananaModelRoute(getActiveBananaModelForMode(appMode, galleryModel, agentImageModel))
}

export function getBananaDesktopParamGridColumnsForMode(
  appMode: 'gallery' | 'agent',
  galleryModel: string,
  agentImageModel: string,
): string {
  const activeRoute = getActiveBananaModelRouteForMode(appMode, galleryModel, agentImageModel)
  if (activeRoute === 'seedream-images' || activeRoute === 'seedream-visionary-images') return 'grid-cols-[minmax(0,1fr)_6.5rem_6rem_4rem]'
  if (activeRoute === 'midjourney') return 'grid-cols-[minmax(0,1fr)_6rem_10rem_7rem]'
  if (isNanoBanana3Model(getActiveBananaModelForMode(appMode, galleryModel, agentImageModel))) {
    return 'grid-cols-[minmax(0,1fr)_6.5rem_10rem_5rem]'
  }
  if (usesGeminiImageParams(getActiveBananaModelForMode(appMode, galleryModel, agentImageModel))) {
    return 'grid-cols-[minmax(0,1fr)_6.5rem_10rem_4rem]'
  }
  return appMode === 'gallery'
    ? 'grid-cols-[minmax(0,1fr)_6.5rem_5.5rem_4.75rem_4rem]'
    : 'grid-cols-[minmax(0,1fr)_6.5rem_5.5rem_4rem]'
}

export function isGeminiNativeModel(model: string): boolean {
  return getBananaModelRoute(model) === 'gemini-native'
}

export function isBananaT3ImagesModel(model: string): boolean {
  return getBananaModelRoute(model) === 'banana-t3-images'
}

export function isVisionaryImagesModel(model: string): boolean {
  return getBananaModelRoute(model) === 'visionary-images'
}

export function usesGeminiImageParams(model: string): boolean {
  const route = getBananaModelRoute(model)
  return route === 'gemini-native' || route === 'banana-t3-images' || route === 'visionary-images'
}

export function isOpenAIImagesModel(model: string): boolean {
  return getBananaModelRoute(model) === 'openai-images'
}

export function isOpenAIResponsesModel(model: string): boolean {
  return getBananaModelRoute(model) === 'openai-responses'
}
