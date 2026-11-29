import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PARAMS } from '../types'
import { createDefaultOpenAIProfile, DEFAULT_SETTINGS, normalizeSettings } from './apiProfiles'
import { buildMidjourneyRequest } from './midjourneyImageApi'
import { BANANA_GALLERY_MODELS, getBananaModelCreditLabel, getBananaModelCreditsPerImage } from './bananaModels'
import { parseImageModelLineMemory } from './imageModelSelection'
import { normalizeParamsForSettings } from './paramCompatibility'
import { callImageApi } from './api'
import { getMidjourneyTaskParams, getMidjourneyVersionLabel, MIDJOURNEY_VERSION_OPTIONS, midjourneyVersionSelection } from './midjourneyVersions'

const model = 'Midjourney-全系列'
const profile = createDefaultOpenAIProfile({ model })
const options = { settings: DEFAULT_SETTINGS, prompt: 'cup', params: { ...DEFAULT_PARAMS, size: '16:9' }, inputImageDataUrls: [] as string[] }
afterEach(() => vi.restoreAllMocks())

describe('Midjourney all-series migration', () => {
  it('registers the formal and Fast lines while retaining the original per-task price', () => {
    expect(BANANA_GALLERY_MODELS.filter(item => item.providerRoute === 'midjourney').map(item => item.model)).toEqual([model, 'Midjourney-v8.2-Fast'])
    expect(getBananaModelCreditLabel(model)).toBe('3 💎/图，12 💎/组')
    expect(getBananaModelCreditsPerImage(model)).toBe(3)
    expect(parseImageModelLineMemory('{"midjourney-v82":"Midjourney v8.2-High"}')).toEqual({ 'midjourney-v82': model })
  })

  it.each(['8.2', '8.1', '8', '7', '6.1', '6', '5.2', '5.1', '5'])('sends Midjourney version %s with a strict whitelist', version => {
    expect(buildMidjourneyRequest({ ...options, params: { ...options.params, n: 4, midjourneyVersion: version, midjourneyHd: true, midjourneyQuality: '2', quality: 'max', output_format: 'gif' } }, profile)).toEqual({ model, prompt: 'cup', size: '16:9', n: 1, quality: 'auto', version })
  })

  it.each(['7', '6', '5'])('sends only Niji version %s', midjourneyNijiVersion => {
    const payload = buildMidjourneyRequest({ ...options, params: { ...options.params, midjourneyNijiVersion } }, profile)
    expect(payload).toMatchObject({ model, niji_version: midjourneyNijiVersion })
    expect(payload).not.toHaveProperty('version')
  })

  it('defaults to 8.2 and rejects mutual, numeric and invalid versions', () => {
    expect(buildMidjourneyRequest(options, profile)).toMatchObject({ version: '8.2' })
    for (const patch of [{ midjourneyVersion: '8.2', midjourneyNijiVersion: '7' }, { midjourneyVersion: 8.2 }, { midjourneyVersion: '9' }, { midjourneyNijiVersion: '8' }]) {
      expect(() => buildMidjourneyRequest({ ...options, params: { ...options.params, ...patch } as never }, profile)).toThrow(/版本|互斥/)
    }
  })

  it('migrates only exact legacy OpenAI models, leaving other providers and similarly named models intact', () => {
    const custom = { id: 'custom-mj', name: 'Custom', template: 'http-image', submit: { path: 'images/generations' } }
    const settings = normalizeSettings({ ...DEFAULT_SETTINGS, customProviders: [custom], profiles: [
      { ...profile, id: 'low', model: 'Midjourney v8.2-Low' },
      { ...profile, id: 'high', model: 'Midjourney v8.2-High' },
      { ...profile, id: 'custom', provider: 'custom-mj', model: 'Midjourney v8.2-Low' },
      { ...profile, id: 'other', model: 'other-Midjourney v8.2-Low' },
      { ...profile, id: 'fal', provider: 'fal', model: 'Midjourney v8.2-High' },
    ], activeProfileId: 'low', agentImageModel: 'Midjourney v8.2-High' } as never)
    expect(settings.profiles.map(item => item.model)).toEqual([model, model, 'Midjourney v8.2-Low', 'other-Midjourney v8.2-Low', 'Midjourney v8.2-High'])
    expect(settings.agentImageModel).toBe(model)
  })

  it('clears legacy quality and HD, retains the selected version and clears it on model switch', () => {
    const settings = normalizeSettings({ ...DEFAULT_SETTINGS, profiles: [profile], activeProfileId: profile.id })
    const params = normalizeParamsForSettings({ ...options.params, midjourneyVersion: '6.1', midjourneyQuality: '2', midjourneyHd: true }, settings)
    expect(params).toMatchObject({ midjourneyVersion: '6.1', quality: 'auto' })
    expect(params.midjourneyQuality).toBeUndefined()
    expect(params.midjourneyHd).toBeUndefined()
    const gpt = createDefaultOpenAIProfile({ model: 'gpt-image-2' })
    const next = normalizeParamsForSettings(params, normalizeSettings({ ...settings, profiles: [gpt], activeProfileId: gpt.id }))
    expect(next.midjourneyVersion).toBeUndefined()
    expect(next.midjourneyNijiVersion).toBeUndefined()
    expect(next.size).not.toContain(':')
  })

  it.each(['Midjourney v8.2-Low', 'Midjourney v8.2-High', model])('allows five references for %s', oldModel => {
    const refs = Array(5).fill('https://example.com/ref.png')
    expect(buildMidjourneyRequest({ ...options, inputImageDataUrls: refs }, { ...profile, model: oldModel }).images).toHaveLength(5)
    expect(() => buildMidjourneyRequest({ ...options, inputImageDataUrls: [...refs, refs[0]] }, profile)).toThrow('最多 5')
  })

  it('supplies exactly twelve mutually exclusive UI selections', () => {
    expect(MIDJOURNEY_VERSION_OPTIONS).toHaveLength(12)
    for (const item of MIDJOURNEY_VERSION_OPTIONS) {
      const params = midjourneyVersionSelection(item.value)
      expect(Object.values(params).filter(value => value !== undefined)).toHaveLength(1)
      expect(buildMidjourneyRequest({ ...options, params: { ...options.params, ...params } }, profile)).toMatchObject({ model })
    }
    expect({ ...midjourneyVersionSelection('mj:5'), ...midjourneyVersionSelection('niji:6') }).toEqual({ midjourneyVersion: undefined, midjourneyNijiVersion: '6' })
  })

  it('defaults absent historical versions only for exact legacy names and never mutates the original record', () => {
    for (const apiModel of ['Midjourney v8.2-Low', 'Midjourney v8.2-High']) {
      const task = { params: { ...DEFAULT_PARAMS }, apiModel }
      const params = getMidjourneyTaskParams(task)
      expect(params.midjourneyVersion).toBe('8.2')
      expect(task.params).not.toHaveProperty('midjourneyVersion')
      expect(getMidjourneyVersionLabel(params, apiModel)).toBe('Midjourney 8.2')
    }
    for (const apiModel of [model, 'gpt-image-2', 'my-Midjourney v8.2-Low']) {
      const task = { params: { ...DEFAULT_PARAMS }, apiModel }
      expect(getMidjourneyTaskParams(task)).toBe(task.params)
      expect(getMidjourneyVersionLabel(task.params, apiModel)).toBeUndefined()
    }
    expect(getMidjourneyTaskParams({ params: { ...DEFAULT_PARAMS }, apiModel: 'Midjourney v8.2-Low', apiProvider: 'custom' }).midjourneyVersion).toBeUndefined()
  })

  it('preserves a matching custom provider model in both configuration and its actual outgoing request', async () => {
    const custom = { id: 'custom-mj', name: 'Custom', template: 'http-image', submit: { path: 'render', method: 'POST', body: { model: '$profile.model', prompt: '$prompt' }, result: { b64JsonPaths: ['data.*.b64_json'] } } }
    const settings = normalizeSettings({ ...DEFAULT_SETTINGS, customProviders: [custom], profiles: [{ ...profile, apiKey: 'mock-key', provider: 'custom-mj', model: 'Midjourney v8.2-Low' }], activeProfileId: profile.id } as never)
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ data: [{ b64_json: 'YQ==' }] }), { headers: { 'Content-Type': 'application/json' } }))
    await callImageApi({ ...options, settings })
    expect(fetchMock.mock.calls[0][0]).toBe('https://vip.aittco.com/v1/render')
    expect(JSON.parse(fetchMock.mock.calls[0][1]?.body as string).model).toBe('Midjourney v8.2-Low')
  })
})
