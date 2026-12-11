import { describe, expect, it } from 'vitest'
import { GEMINI_IMAGE_SIZES, getGeminiOutputPixels, normalizeGeminiAspectRatio, normalizeGeminiImageSize } from './geminiImageSizing'

describe('geminiImageSizing', () => {
  it('returns official output pixels', () => {
    expect(getGeminiOutputPixels('16:9', '4K')).toBe('5504x3072')
    expect(getGeminiOutputPixels('1:1', '1K')).toBe('1024x1024')
  })

  it('supports Nano Banana 3 8K output across supported aspect ratios', () => {
    expect(GEMINI_IMAGE_SIZES).toContain('8K')
    expect(getGeminiOutputPixels('1:1', '8K')).toBe('8192x8192')
    expect(getGeminiOutputPixels('16:9', '8K')).toBe('11008x6144')
    expect(getGeminiOutputPixels('9:16', '8K')).toBe('6144x11008')
    expect(getGeminiOutputPixels('21:9', '8K')).toBe('12672x5376')
    expect(normalizeGeminiImageSize('8192x8192')).toBe('8K')
  })

  it('normalizes pixel sizes to the closest supported Gemini aspect ratio', () => {
    expect(normalizeGeminiAspectRatio('2480x3312')).toBe('3:4')
    expect(normalizeGeminiAspectRatio('2352x3520')).toBe('2:3')
    expect(normalizeGeminiAspectRatio('3000x1700')).toBe('16:9')
    expect(normalizeGeminiAspectRatio('1024x1024')).toBe('1:1')
    expect(normalizeGeminiAspectRatio('bad-value')).toBe('1:1')
  })
})
