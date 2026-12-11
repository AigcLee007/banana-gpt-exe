import { describe, expect, it } from 'vitest'
import { BANANA_GALLERY_MODELS, getBananaModelCreditLabel } from './bananaModels'
import {
  IMAGE_MODEL_FAMILIES, getImageModelFamily, getImageModelSelectionLabel,
  getPreferredImageModel, parseImageModelLineMemory,
  rememberImageModelLine, positionImageModelPicker,
} from './imageModelSelection'

describe('image model families and lines', () => {
  it('includes every selectable request ID exactly once and excludes the hidden legacy route', () => {
    const ids = IMAGE_MODEL_FAMILIES.flatMap(family => family.lines.map(line => line.model))
    expect(ids.sort()).toEqual(BANANA_GALLERY_MODELS.map(line => line.model).sort())
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).not.toContain('gpt-5.5')
    expect(ids).not.toContain('seedream-5-pro')
    expect(IMAGE_MODEL_FAMILIES).toHaveLength(8)
    expect(IMAGE_MODEL_FAMILIES.map(family => family.id)).toEqual([
      'nano-banana-pro',
      'nano-banana-2.1',
      'nano-banana-3',
      'gpt-image-2.6-sunburst',
      'gpt-image-2.5-sunburst',
      'gpt-image-2',
      'seedream-v5.5',
      'midjourney-v82',
    ])
  })

  it('groups Nano Banana Pro routes and removes the retired Nano Banana 2 models', () => {
    expect(getImageModelFamily('nano-banana-pro-official-t3')?.label).toBe('Nano Banana Pro')
    expect(getImageModelFamily('Nano Banana Pro')?.lines.map(line => line.model)).toEqual([
      'nano-banana-pro-official-t3', 'nano-banana-pro-better', 'gemini-3-pro-image-preview', 'nano-banana-pro',
    ])
    expect(getImageModelFamily('gemini-3.1-flash-image-preview')).toBeUndefined()
    expect(getImageModelFamily('gemini-3.1-flash-lite-image')).toBeUndefined()
  })

  it.each(['gpt-image-2.5-sunburst', 'gpt-image-2'])('provides all four requested lines for %s in order', (model) => {
    expect(getImageModelFamily(model)?.lines.map(({ model: id, label }) => [id, label])).toEqual([
      [`${model}-official`, '官转线路'],
      [`${model}-better`, '稳定优质'],
      [`${model}-better-4K`, '4K专线'],
      [model, '特价线路'],
    ])
  })

  it('keeps compact labels separate from prices and configured capability tags', () => {
    expect(getImageModelSelectionLabel('nano-banana-pro-official-t3')).toBe('Nano Banana Pro · 官方 T3')
    expect(getImageModelSelectionLabel('gemini-3-pro-image-preview')).toBe('Nano Banana Pro · 特价')
    expect(getImageModelSelectionLabel('seedream-5-pro')).toBe('seedream-5-pro')
    expect(getImageModelSelectionLabel('unknown-model')).toBe('unknown-model')
    expect(getImageModelFamily('gpt-image-2.5-sunburst')?.lines[0].capabilities).toContain('支持 Max')
    expect(getImageModelFamily('seedream-5-pro')).toBeUndefined()
  })

  it('keeps the four Nano Banana 2.1 lines in their own family', () => {
    const family = getImageModelFamily('nano-banana-2.1-T3')
    expect(family?.label).toBe('Nano Banana 2.1')
    expect(family?.lines.map(({ model, label }) => [model, label])).toEqual([
      ['nano-banana-2.1-T3', '官方 T3'],
      ['nano-banana-2.1-better', '官方优质'],
      ['nano-banana-2.1-L', '特价线路'],
      ['nano-banana-2.1-V', '稳定线路'],
    ])
  })

  it('groups the Nano Banana 3 routes with their exact public model IDs', () => {
    const family = getImageModelFamily('gemini-nano-banana-3-offical')
    expect(family?.label).toBe('Nano Banana 3')
    expect(family?.lines.map(({ model, label }) => [model, label])).toEqual([
      ['gemini-nano-banana-3-offical', '官转线路'],
      ['gemini-nano-banana-3', '稳定线路'],
    ])
  })

  it.each([['1K', '10.0 💎'], ['2K', '10.0 💎'], ['4K', '12.5 💎']] as const)(
    'reuses configured T3 prices at %s without changing price formatting', (size, price) => {
      const t3 = getImageModelFamily('nano-banana-pro-official-t3')!.lines[0]
      expect(getBananaModelCreditLabel(t3.model, size)).toBe(price)
    },
  )
})

describe('per-family line memory', () => {
  it('restores the saved Sunburst 4K line with the corrected model ID', () => {
    expect(parseImageModelLineMemory(JSON.stringify({ 'gpt-image-2.6-sunburst': 'gpt-image-2.6-sunburstbetter-4K' })))
      .toEqual({ 'gpt-image-2.6-sunburst': 'gpt-image-2.6-sunburst-better-4K' })
  })

  it('restores a family line without allowing another family or stale IDs to override it', () => {
    const memory = rememberImageModelLine({}, 'nano-banana-pro-official-t3')
    const family = getImageModelFamily('gemini-3-pro-image-preview')!
    expect(getPreferredImageModel(family, memory)).toBe('nano-banana-pro-official-t3')
    expect(getPreferredImageModel(family, { [family.id]: 'gpt-image-2' })).toBe('gemini-3-pro-image-preview')
    expect(getPreferredImageModel(family, { [family.id]: 'removed-model' })).toBe('gemini-3-pro-image-preview')
    expect(rememberImageModelLine(memory, 'unknown')).toEqual(memory)
    expect(memory).toEqual({ [family.id]: 'nano-banana-pro-official-t3' })
  })

  it('validates persisted data and ignores malformed, stale and cross-family entries', () => {
    const family = getImageModelFamily('nano-banana-pro')!
    expect(parseImageModelLineMemory(JSON.stringify({ [family.id]: 'nano-banana-pro', unknown: 'fake' })))
      .toEqual({ [family.id]: 'nano-banana-pro' })
    for (const value of [null, '', '{', 'null', '[]', '42', '{"nano-banana-pro":"gpt-image-2"}']) {
      expect(parseImageModelLineMemory(value)).toEqual({})
    }
  })
})

describe('image picker viewport placement', () => {
  it('opens above a bottom composer within the desktop viewport', () => {
    const pos = positionImageModelPicker({ left: 100, top: 650, bottom: 684 }, 1200, 800)
    expect(pos.placement).toBe('top')
    expect(pos.top + pos.height).toBeLessThanOrEqual(642)
    expect(pos.width).toBe(560)
    expect(pos.height).toBe(384)
    expect(pos.left).toBeGreaterThanOrEqual(8)
  })

  it('opens below when there is enough room for the compact four-line height', () => {
    const pos = positionImageModelPicker({ left: 100, top: 600, bottom: 640 }, 1200, 1100)
    expect(pos.placement).toBe('bottom')
    expect(pos.height).toBe(384)
  })

  it('keeps narrow and short viewport panels inside all screen edges', () => {
    for (const [width, height] of [[375, 812], [320, 300], [900, 240]]) {
      const pos = positionImageModelPicker({ left: width - 80, top: height - 80, bottom: height - 48 }, width, height)
      expect(pos.left).toBeGreaterThanOrEqual(8)
      expect(pos.top).toBeGreaterThanOrEqual(8)
      expect(pos.left + pos.width).toBeLessThanOrEqual(width - 8)
      expect(pos.top + pos.height).toBeLessThanOrEqual(height - 8)
    }
  })
})
