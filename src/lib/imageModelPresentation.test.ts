import { describe, expect, it } from 'vitest'
import { BANANA_SELECTABLE_MODELS } from './bananaModels'
import { getImageModelPresentation } from './imageModelPresentation'
import { getImageReferenceLimit } from './midjourneyModels'
import { MIDJOURNEY_FAST_MODEL, MIDJOURNEY_MODEL } from './midjourneyVersions'
import { calculateImageSize, getImageSizeTier } from './size'

describe('image line presentation', () => {
  it('provides consistent facts with explicit billing units for every selectable line', () => {
    for (const entry of BANANA_SELECTABLE_MODELS) {
      const info = getImageModelPresentation(entry.model, '2K')
      expect(info.specification.label).toBe(entry.providerRoute === 'midjourney' ? '版本' : '清晰度')
      expect(info.referenceLabel).toBe(`最多 ${getImageReferenceLimit(entry.model)} 张`)
      expect(info.primaryPrice).toMatch(/💎\/(图|组)$|^价格待配置$/)
      expect(info.details.map(row => row.label)).toEqual([info.specification.label, '参考图', '特殊能力', '使用限制', '计费方式'])
      expect(JSON.stringify(info)).not.toMatch(/最快|更稳定|最高画质/)
    }
  })

  it('keeps Seedream official tier prices and reference surcharge separate from special pricing', () => {
    for (const [size, credits] of [['1K', 4.5], ['1.5K', 5], ['2K', 6.2]] as const) {
      const info = getImageModelPresentation('seedream-v5.5', size)
      expect(info.primaryPrice).toBe(`${credits} 💎/图`)
      expect(info.secondaryPrice).toBe('参考图 0.6 💎/张')
      expect(info.priceContext).toBe(`当前 ${size}`)
      expect(info.details.at(-1)?.value).toContain('1K：4.5')
      expect(info.details.at(-1)?.value).toContain('1.5K：5')
      expect(info.details.at(-1)?.value).toContain('2K：6.2')
    }
    const special = getImageModelPresentation('seedream-5.5', '1.5K')
    expect(special.specification.value).toBe('1K / 2K')
    expect(special.priceContext).toBe('当前 2K')
    expect(special.secondaryPrice).toBeUndefined()
    expect(special.primaryPrice).toBe('3.75 💎/图')
    expect(special.referenceLabel).toBe('最多 9 张')
    expect(special.details.find(row => row.label === '使用限制')?.value).toContain('不支持遮罩')
    expect(getImageModelPresentation('seedream-v5.5', '4K').priceContext).toBe('当前 2K')
  })

  it('makes task price primary and describes usual rather than guaranteed four-image output', () => {
    const full = getImageModelPresentation(MIDJOURNEY_MODEL, '2K')
    expect(full.primaryPrice).toBe('12 💎/组')
    expect(full.secondaryPrice).toBe('通常 4 张，折合 3 💎/图')
    expect(full.specification.value).toBe('12 个版本可选')
    expect(full.details[0].value).toContain('Niji 7')
    const fast = getImageModelPresentation(MIDJOURNEY_FAST_MODEL, '4K')
    expect(fast.primaryPrice).toBe('8 💎/组')
    expect(fast.secondaryPrice).toBe('通常 4 张，折合 2 💎/图')
    expect(fast.specification.value).toBe('固定 8.2')
    expect(fast.details[0].value).not.toContain('Niji')
  })

  it('uses real quality and output flags instead of arbitrary capability chips', () => {
    expect(getImageModelPresentation('gpt-image-2.6-sunburst-official', '2K').details[2].value).toContain('Max')
    expect(getImageModelPresentation('gpt-image-2.5-sunburst-better', '2K').details[2].value).not.toContain('Max')
    const animated = getImageModelPresentation('gpt-image-2.6-sunburst-1k', '4K')
    expect(animated.specification.value).toBe('仅 1K')
    expect(animated.priceContext).toBe('当前 1K')
    expect(animated.details[2].value).toContain('GIF / SVG')
    expect(getImageModelPresentation('custom-model', '2K').primaryPrice).toBe('价格待配置')
  })

  it('shows all configured Nano Banana 3 tiers when viewing 8K pricing', () => {
    const info = getImageModelPresentation('gemini-nano-banana-3', '8K' as never)
    expect(info.specification.value).toBe('1K / 2K / 4K / 8K')
    expect(info.priceContext).toBe('当前 8K')
    expect(info.primaryPrice).toBe('6.25 💎/图')
    expect(info.details.find(row => row.label === '特殊能力')?.value).toContain('网页搜索')
    expect(info.details.find(row => row.label === '特殊能力')?.value).toContain('透明背景')
    expect(info.details.find(row => row.label === '特殊能力')?.value).toContain('推理强度')
    expect(info.details.find(row => row.label === '特殊能力')?.value).toContain('多图层分层')
  })

  it('explains mode and reference restrictions rather than advertising unsupported Agent formats', () => {
    const gallery = getImageModelPresentation('gpt-image-2.6-sunburst-1k', '1K', 'gallery')
    const agent = getImageModelPresentation('gpt-image-2.6-sunburst-1k', '1K', 'agent')
    expect(gallery.details[2].value).toContain('GIF / SVG 输出')
    expect(gallery.details[3].value).toContain('SVG 仅支持无参考图的文生图')
    expect(agent.details[2].value).not.toContain('GIF / SVG 输出')
    expect(agent.details[3].value).toContain('Agent 模式只能输出位图格式')
  })

  it('uses pixel budgets for wide and portrait size tiers and does not call automatic size current 2K', () => {
    for (const tier of ['1K', '2K', '4K'] as const) {
      for (const ratio of ['1:1', '16:9', '9:16', '21:9']) expect(getImageSizeTier(calculateImageSize(tier, ratio)!)).toBe(tier)
    }
    expect(getImageSizeTier('auto')).toBeUndefined()
    expect(getImageModelPresentation('gpt-image-2.6-sunburst', undefined).priceContext).toBe('自动尺寸')
    expect(getImageModelPresentation('gpt-image-2.6-sunburst-better-4K', undefined).priceContext).toBe('当前 4K')
  })
})
