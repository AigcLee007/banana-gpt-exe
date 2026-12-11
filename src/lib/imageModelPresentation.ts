import { GEMINI_IMAGE_SIZES } from './geminiImageSizing'
import { getBananaModelById, getBananaModelCreditsPerImage, getBananaQualityOptions, getBananaSupportedSizeTiers, isNanoBanana3Model, type ImageModelPriceSize } from './bananaModels'
import { getImageReferenceLimit } from './midjourneyModels'
import { getMidjourneyVersionOptions, isMidjourneyModel } from './midjourneyVersions'
import { isSeedream55Model, isSeedream55VisionaryModel, SEEDREAM_55_REFERENCE_CREDITS, SEEDREAM_55_SIZES, SEEDREAM_55_VISIONARY_SIZES } from './seedream55'
import type { CatalogScope } from './imageModelCatalog'

export interface ImageLineDetail { label: string; value: string }
export interface ImageModelPresentation {
  specification: ImageLineDetail
  referenceLabel: string
  primaryPrice: string
  secondaryPrice?: string
  priceContext?: string
  details: ImageLineDetail[]
}

/** Presentation follows the same structured limits used by request validation, never free-form marketing chips. */
export function getImageModelPresentation(model: string, imageSize: ImageModelPriceSize | undefined, scope: CatalogScope = 'gallery'): ImageModelPresentation {
  const entry = getBananaModelById(model)
  const midjourney = isMidjourneyModel(model)
  const officialSeedream = isSeedream55Model(model)
  const specialSeedream = isSeedream55VisionaryModel(model)
  const seedream = officialSeedream || specialSeedream
  const sizes: readonly ImageModelPriceSize[] = isNanoBanana3Model(model) ? GEMINI_IMAGE_SIZES
    : officialSeedream ? SEEDREAM_55_SIZES
    : specialSeedream ? SEEDREAM_55_VISIONARY_SIZES : getBananaSupportedSizeTiers(model)
  // Browsing a different family must show the price for a supported setting, not an impossible 4K/1.5K selection.
  const priceSize = imageSize !== undefined && sizes.includes(imageSize) ? imageSize : sizes.includes('2K') ? '2K' : sizes[0]
  const versions = midjourney ? getMidjourneyVersionOptions(model) : []
  const specification = midjourney
    ? { label: '版本', value: versions.length === 1 ? '固定 8.2' : `${versions.length} 个版本可选` }
    : { label: '清晰度', value: !entry ? '待确认' : sizes.length === 1 ? `仅 ${sizes[0]}` : sizes.join(' / ') }
  const referenceLabel = entry?.supportsReferenceImages ? `最多 ${getImageReferenceLimit(model)} 张` : '不支持'
  const group = entry?.groupPrice
  const groupCredits = midjourney ? entry?.pricePerTaskCredits : group?.credits
  const credits = getBananaModelCreditsPerImage(model, priceSize)
  const primaryPrice = midjourney || group
    ? groupCredits === undefined ? '价格待配置' : `${groupCredits} 💎/组`
    : credits === undefined ? '价格待配置' : `${seedream || !Number.isInteger(credits) ? credits : credits.toFixed(1)} 💎/图`
  const secondaryPrice = officialSeedream ? `参考图 ${SEEDREAM_55_REFERENCE_CREDITS} 💎/张`
    : midjourney && entry?.pricePerImageCredits !== undefined ? `通常 4 张，折合 ${entry.pricePerImageCredits} 💎/图`
    : group ? `${group.imageCount} 张，折合 ${Number((group.credits / group.imageCount).toFixed(3))} 💎/图` : undefined
  const special: string[] = []
  if (entry?.providerRoute === 'openai-images' && getBananaQualityOptions(model).includes('max')) special.push('Max 质量')
  if (entry?.supportsOutputOptions) special.push(...(scope === 'gallery' ? ['GIF / SVG 输出'] : []), '复杂度调节')
  if (isNanoBanana3Model(model)) special.push('网页搜索', '透明背景', '推理强度调节', '多图层分层')
  if (seedream) special.push('画幅比例选择')
  if (midjourney && versions.length > 1) special.push('Midjourney / Niji 版本选择')
  let restrictions = midjourney ? '按组生成；通常每组 4 张，以实际返回数量为准；不支持遮罩'
    : seedream ? `${specialSeedream ? '不支持 1.5K；' : ''}不支持遮罩`
    : sizes.length === 1 ? `仅支持 ${sizes[0]} 清晰度` : '清晰度与参考图数量以本线路范围为准'
  if (entry?.supportsOutputOptions) restrictions += scope === 'agent'
    ? '；Agent 模式只能输出位图格式，不支持 GIF / SVG'
    : '；SVG 仅支持无参考图的文生图'
  const billing = officialSeedream ? '出图按清晰度计费：1K：4.5、1.5K：5、2K：6.2 💎/图；参考图另计 0.6 💎/张，按实际调用数量结算'
    : midjourney ? `${primaryPrice}，一次任务为一组；每图价格按通常 4 张折算，按组结算`
    : group ? `${primaryPrice}，每组 ${group.imageCount} 张`
    : credits === undefined ? '价格待配置' : `${primaryPrice}，按实际出图数量结算`
  return {
    specification, referenceLabel, primaryPrice, secondaryPrice,
    priceContext: !midjourney && entry ? imageSize === undefined && sizes.length > 1 ? '自动尺寸' : `当前 ${priceSize}` : undefined,
    details: [
      midjourney ? { label: '版本', value: versions.map(option => option.label).join(' / ') } : specification,
      { label: '参考图', value: referenceLabel },
      { label: '特殊能力', value: special.join(' · ') || '未配置额外功能' },
      { label: '使用限制', value: restrictions },
      { label: '计费方式', value: billing },
    ],
  }
}

export function getImageModelFamilySummary(models: readonly string[]): string {
  if (models.length && models.every(isMidjourneyModel)) return '按组生成，通常每组 4 张，以实际返回为准'
  return models.length && models.every(model => getBananaModelById(model)?.supportsReferenceImages)
    ? '共同能力：文生图 · 参考图生成' : '选择线路，查看适用规格与计费方式'
}
