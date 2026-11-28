import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PARAMS, type TaskParams } from '../types'
import { createDefaultOpenAIProfile, DEFAULT_SETTINGS, normalizeSettings } from './apiProfiles'
import { callImageApi } from './api'
import { getBananaModelCreditLabel, getBananaSupportedSizeTiers, usesGeminiImageParams } from './bananaModels'
import { getImageModelFamily, getImageModelSelectionLabel, getPreferredImageModel, parseImageModelLineMemory, rememberImageModelLine } from './imageModelSelection'
import { getImageReferenceLimit } from './midjourneyModels'
import { normalizeParamsForSettings } from './paramCompatibility'
import { buildSeedream55VisionaryRequest } from './seedream55'

const model = 'seedream-5.5'
const png = 'data:image/png;base64,aW1hZ2U='
function settings(id = model, overrides = {}) {
  const profile = createDefaultOpenAIProfile({ model: id, apiKey: 'test-key', apiMode: 'images', baseUrl: 'https://vip.aittco.com/v1', apiProxy: false, ...overrides })
  return normalizeSettings({ ...DEFAULT_SETTINGS, profiles: [profile], activeProfileId: profile.id, agentImageModel: id })
}
const params: TaskParams = { ...DEFAULT_PARAMS, size: '16:9', seedreamResolution: '2K' }
const response = () => new Response(JSON.stringify({ data: [{ b64_json: 'aW1hZ2U=' }] }))
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers() })

describe('Seedream 5.5 Visionary line', () => {
  it('shares the existing family, remembers the actual line and keeps its own capabilities and price', () => {
    const family = getImageModelFamily(model)!
    expect(family.id).toBe('seedream-v5.5')
    expect(family.lines.map(line => [line.model, line.label])).toEqual([['seedream-v5.5', '官转线路'], [model, '特价线路']])
    expect(getImageModelSelectionLabel(model)).toContain('特价')
    for (const scope of ['gallery', 'agent']) {
      const memory = parseImageModelLineMemory(JSON.stringify(rememberImageModelLine({}, model)))
      expect(getPreferredImageModel(family, memory), scope).toBe(model)
    }
    expect(getBananaModelCreditLabel(model)).toBe('3.75 💎/图')
    expect(getBananaModelCreditLabel('seedream-v5.5')).toBe('4.5 💎/图 + 0.6 💎/参考图')
    expect(getBananaSupportedSizeTiers(model)).toEqual(['1K', '2K'])
    expect(getImageReferenceLimit(model)).toBe(9)
    expect(getImageReferenceLimit('seedream-v5.5')).toBe(10)
    expect(usesGeminiImageParams(model)).toBe(false)
  })
  it.each(['gallery', 'agent'] as const)('uses the correct JSON endpoint with or without references in %s', async sourceMode => {
    for (const refs of [[], [png, 'https://example.com/second.png']]) {
      const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(response())
      const result = await callImageApi({ settings: settings(), sourceMode, prompt: 'cup', params: { ...params, output_format: 'svg', transparent_output: true, midjourneyHd: true }, inputImageDataUrls: refs })
      expect(fetchMock).toHaveBeenCalledTimes(1)
      const [url, init] = fetchMock.mock.calls[0]
      expect(url).toBe(`https://vip.aittco.com/v1/images/${refs.length ? 'edits' : 'generations'}`)
      expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json')
      expect(JSON.parse(String(init?.body))).toEqual({ model, prompt: 'cup', resolution: '2K', size: '16:9', quality: 'auto', n: 1, ...(refs.length ? { images: refs } : {}) })
      expect(result.images).toEqual([png])
      vi.restoreAllMocks()
    }
  })
  it('accepts nine ordered references and rejects ten, incompatible MIME/URLs and invalid size/resolution', () => {
    const refs = Array.from({ length: 9 }, (_, i) => `https://example.com/${i}.png`)
    expect(buildSeedream55VisionaryRequest('p', params, refs).images).toEqual(refs)
    expect(() => buildSeedream55VisionaryRequest('p', params, [...refs, png])).toThrow(/9/)
    for (const ref of ['http://example.com/a.png', 'https://name:password@example.com/a.png', 'data:image/gif;base64,YQ==', 'data:image/svg+xml;base64,YQ==', 'data:image/png;base64,abc']) {
      expect(() => buildSeedream55VisionaryRequest('p', params, [ref])).toThrow(/参考图/)
    }
    for (const patch of [{ size: '2048x2048' }, { size: '1:4' }, { seedreamResolution: '1.5K' }, { seedreamResolution: '4K' }]) {
      expect(() => buildSeedream55VisionaryRequest('p', { ...params, ...patch } as TaskParams, [])).toThrow()
    }
  })
  it('enforces the decoded 20 MiB boundary per Base64 image', () => {
    const base64 = 'A'.repeat(Math.ceil(20 * 1024 * 1024 / 3) * 4)
    expect(buildSeedream55VisionaryRequest('p', params, ['data:image/png;base64,' + base64.slice(0, -1) + '=']).images).toHaveLength(1)
    expect(() => buildSeedream55VisionaryRequest('p', params, ['data:image/png;base64,' + base64])).toThrow(/20 MiB/)
  })
  it('normalizes line changes without leaking other models parameters', () => {
    const next = normalizeParamsForSettings({ ...DEFAULT_PARAMS, size: '2048x1152', quality: 'high', transparent_output: true, midjourneyVersion: '7', geminiImageSize: '4K' }, settings())
    expect(next).toMatchObject({ size: '16:9', seedreamResolution: '2K', quality: 'auto', transparent_output: false })
    expect(next.geminiImageSize).toBeUndefined()
    expect(next.midjourneyVersion).toBeUndefined()
    const standard = normalizeParamsForSettings({ ...next, seedreamResolution: '1K' }, settings('seedream-v5.5'))
    expect(standard.size).toBe('1360x768')
    expect(standard.seedreamResolution).toBeUndefined()
    const gpt = normalizeParamsForSettings(next, settings('gpt-image-2'))
    expect(gpt.seedreamResolution).toBeUndefined()
    expect(gpt.size).not.toBe('16:9')
  })
  it('splits multiple outputs into n=1 calls through the enabled web proxy', async () => {
    vi.stubEnv('VITE_API_PROXY_AVAILABLE', 'true')
    vi.stubEnv('VITE_DEFAULT_API_URL', 'https://vip.aittco.com/v1')
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response())
    const result = await callImageApi({ settings: settings(model, { apiProxy: true }), prompt: 'p', params: { ...params, n: 2 }, inputImageDataUrls: [png] })
    expect(result.images).toHaveLength(2)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    for (const [url, init] of fetchMock.mock.calls) {
      expect(url).toBe('/api-proxy/images/edits')
      expect(JSON.parse(String(init?.body)).n).toBe(1)
    }
  })
  it('uses the desktop proxy, retains URLs, and rejects masks before submitting', async () => {
    vi.stubGlobal('window', { location: { protocol: 'app:', origin: 'app://local' } })
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ data: [{ url: 'https://visionary.beer/result.png' }] })))
    const result = await callImageApi({ settings: settings(), prompt: 'p', params, inputImageDataUrls: [png] })
    expect(result.images).toEqual(['https://visionary.beer/result.png'])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/desktop-api-proxy')
    expect(new Headers(init?.headers).get('X-Desktop-Api-Target')).toBe('https://vip.aittco.com/v1/images/edits')
    fetchMock.mockClear()
    await expect(callImageApi({ settings: settings(), prompt: 'p', params, inputImageDataUrls: [png], maskDataUrl: png })).rejects.toThrow(/遮罩/)
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it.each([408, 504, 524])('explains a %s timeout without another paid submission', async status => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('timeout', { status }))
    await expect(callImageApi({ settings: settings(), prompt: 'p', params, inputImageDataUrls: [] })).rejects.toThrow(/New API.*原任务/)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
  it('does not retry an upstream service error', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ error: { message: 'service error' } }), { status: 500 }))
    await expect(callImageApi({ settings: settings(), prompt: 'p', params, inputImageDataUrls: [png] })).rejects.toThrow('service error')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
  it('explains client timeouts without another paid submission', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))))
    const result = callImageApi({ settings: settings(model, { timeout: 1 }), prompt: 'p', params, inputImageDataUrls: [] })
    const assertion = expect(result).rejects.toThrow(/New API.*原任务/)
    await vi.advanceTimersByTimeAsync(1100)
    await assertion
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
