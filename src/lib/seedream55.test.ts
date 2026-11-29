import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PARAMS } from '../types'
import { DEFAULT_SETTINGS } from './apiProfiles'
import { callImageApi } from './api'
import { getBananaModelById, getBananaModelCreditLabel, getBananaModelCreditsPerImage } from './bananaModels'
import { getImageReferenceLimit } from './midjourneyModels'
import { normalizeParamsForSettings } from './paramCompatibility'
import { getImageModelFamily, rememberImageModelLine, getPreferredImageModel } from './imageModelSelection'
import { buildSeedream55Request, estimateSeedream55Credits, getSeedream55Size, getSeedream55SizeSelection, SEEDREAM_55_SIZES, SEEDREAM_55_RATIOS } from './seedream55'

function settings(model = 'seedream-v5.5') {
  return { ...DEFAULT_SETTINGS, model, apiKey: 'test-key', baseUrl: 'https://vip.aittco.com/v1',
    profiles: DEFAULT_SETTINGS.profiles.map(p => ({ ...p, model, apiKey: 'test-key', baseUrl: 'https://vip.aittco.com/v1', apiMode: 'images' as const, apiProxy: false })) }
}
const png = 'data:image/png;base64,aW1hZ2U='
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals() })

describe('Seedream 5.5 contract', () => {
  it('maps landscape, portrait and square choices to real request dimensions', () => {
    expect(getSeedream55Size('1.5K', '16:9')).toBe('2048x1152')
    expect(getSeedream55Size('1.5K', '9:16')).toBe('1152x2048')
    expect(getSeedream55Size('2K', '1:1')).toBe('2048x2048')
    expect(getSeedream55Size('2K', 'auto')).toBe('2K')
    for (const resolution of SEEDREAM_55_SIZES) for (const ratio of SEEDREAM_55_RATIOS) {
      const size = getSeedream55Size(resolution, ratio)
      expect(getSeedream55SizeSelection(size)).toEqual({ resolution, ratio })
      expect(buildSeedream55Request('p', size, [], false).size).toBe(size)
      expect(normalizeParamsForSettings({ ...DEFAULT_PARAMS, size }, settings()).size).toBe(size)
    }
  })
  it('rejects dimensions outside Seedream limits, without applying GPT pixel constraints', () => {
    expect(buildSeedream55Request('p', '2880x1440', [], false).size).toBe('2880x1440')
    for (const size of ['512x512', '4096x4096', '99999x20', '0x2048']) {
      expect(() => buildSeedream55Request('p', size, [], false)).toThrow(/尺寸/)
    }
  })
  it('registers a selectable and remembered family while retaining legacy history metadata', () => {
    expect(getBananaModelById('seedream-v5.5')?.displayName).toContain('Seedream 5.5')
    expect(getBananaModelById('seedream-5-pro')?.model).toBe('seedream-5-pro')
    const family = getImageModelFamily('seedream-v5.5')!
    expect(getPreferredImageModel(family, rememberImageModelLine({}, 'seedream-v5.5'))).toBe('seedream-v5.5')
    expect(getImageReferenceLimit('seedream-v5.5')).toBe(10)
    expect(getBananaModelCreditLabel('seedream-v5.5')).toBe('6.2 💎/图 + 0.6 💎/参考图')
    expect(estimateSeedream55Credits(2, 3)).toBe(22.2)
    expect(estimateSeedream55Credits(1, 3)).toBe(20.4)
  })
  it.each([['1K',4.5],['1.5K',5],['2K',6.2]] as const)('prices the official %s tier and pixel ratios without changing reference fees', (resolution,price) => {
    expect(getBananaModelCreditLabel('seedream-v5.5',resolution)).toBe(`${price} 💎/图 + 0.6 💎/参考图`)
    expect(getBananaModelCreditsPerImage('seedream-v5.5',resolution)).toBe(price)
    expect(estimateSeedream55Credits(2,3,resolution)).toBe(Number(((price+1.2)*3).toFixed(3)))
    expect(estimateSeedream55Credits(1,2,getSeedream55Size(resolution,'9:16'))).toBe(Number(((price+0.6)*2).toFixed(3)))
    expect(getBananaModelById('seedream-v5.5')?.capabilities).not.toContain('各尺寸同价')
  })
  it.each(['1K', '1.5K', '2K'])('builds whitelisted JSON for %s, omitting image for text generation', size => {
    expect(buildSeedream55Request(' prompt ', size, [], false)).toEqual({ model: 'seedream-v5.5', prompt: 'prompt', size, n: 1 })
  })
  it('keeps ten ordered references, rejects eleven and invalid sizes/inputs', () => {
    const refs = Array.from({ length: 10 }, (_, i) => `https://example.com/${i}.png`)
    expect(buildSeedream55Request('p', '1K', refs, true)).toEqual({ model: 'seedream-v5.5', prompt: 'p', size: '1K', n: 1, image: refs, response_format: 'b64_json' })
    expect(() => buildSeedream55Request('p', '1K', [...refs, png], false)).toThrow(/10/)
    expect(() => buildSeedream55Request('p', '4K', [], false)).toThrow(/尺寸/)
    expect(() => buildSeedream55Request('p', '1K', ['file:///secret'], false)).toThrow(/参考图/)
    expect(() => buildSeedream55Request(' ', '1K', [], false)).toThrow(/提示词/)
  })
  it('clears incompatible parameters on entering and leaving the model', () => {
    const next = normalizeParamsForSettings({ ...DEFAULT_PARAMS, size: '4096x4096', quality: 'high', transparent_output: true, midjourneyVersion: '7', geminiImageSize: '4K' }, settings())
    expect(next).toMatchObject({ size: '2K', quality: 'auto', transparent_output: false })
    expect(next.midjourneyVersion).toBeUndefined()
    expect(next.geminiImageSize).toBeUndefined()
    expect(normalizeParamsForSettings({ ...next, size: '1.5K' }, settings('gpt-image-2')).size).toBe(DEFAULT_PARAMS.size)
  })
  it.each(['gallery', 'agent'] as const)('uses JSON generations for ordered references in %s and parses base64', async sourceMode => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ data: [{ b64_json: 'aW1hZ2U=' }] })))
    const result = await callImageApi({ settings: settings(), sourceMode, prompt: 'prompt', params: { ...DEFAULT_PARAMS, size: '2048x1152', quality: 'high' }, inputImageDataUrls: [png, 'https://example.com/ref.png'] })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe('https://vip.aittco.com/v1/images/generations')
    const init = fetchMock.mock.calls[0][1]!
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body))).toEqual({ model: 'seedream-v5.5', prompt: 'prompt', size: '2048x1152', n: 1, image: [png, 'https://example.com/ref.png'] })
    expect(result.images).toEqual([png])
  })
  it('splits a requested count into single-image requests through the configured proxy', async () => {
    vi.stubEnv('VITE_API_PROXY_AVAILABLE', 'true')
    vi.stubEnv('VITE_DEFAULT_API_URL', 'https://vip.aittco.com/v1')
    const config = settings()
    config.apiProxy = true
    config.profiles = config.profiles.map(p => ({ ...p, apiProxy: true }))
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ data: [{ b64_json: 'aW1hZ2U=' }] })))
    const result = await callImageApi({ settings: config, prompt: 'prompt', params: { ...DEFAULT_PARAMS, size: '2K', n: 3 }, inputImageDataUrls: [] })
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(result.images).toHaveLength(3)
    for (const [url, init] of fetchMock.mock.calls) {
      expect(url).toBe('/api-proxy/images/generations')
      expect(JSON.parse(String(init!.body))).toEqual({ model: 'seedream-v5.5', prompt: 'prompt', size: '2K', n: 1 })
    }
  })
  it('uses the desktop proxy and never sends the site key to a result image host', async () => {
    vi.stubGlobal('window', { location: { protocol: 'app:', origin: 'app://local' } })
    const remote = 'https://images.example.test/result.png'
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (url === '/desktop-api-proxy') return new Response(JSON.stringify({ data: [{ url: remote }] }))
      return new Response(new Uint8Array([137, 80, 78, 71]), { headers: { 'Content-Type': 'image/png' } })
    })
    // Node does not provide FileReader; the shared parser preserves remote URLs on conversion failure.
    const result = await callImageApi({ settings: settings(), prompt: 'prompt', params: { ...DEFAULT_PARAMS, size: '1K' }, inputImageDataUrls: [] })
    expect(result.rawImageUrls).toContain(remote)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/desktop-api-proxy')
    expect(new Headers(init?.headers).get('X-Desktop-Api-Target')).toBe('https://vip.aittco.com/v1/images/generations')
    for (const [target, request] of fetchMock.mock.calls.slice(1)) {
      expect(String(target)).not.toContain('test-key')
      expect(new Headers(request?.headers).has('Authorization')).toBe(false)
    }
  })
  it('shows upstream failures without silently retrying a paid generation', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ error: { message: 'model not allowed' } }), { status: 403 }))
    await expect(callImageApi({ settings: settings(), prompt: 'prompt', params: { ...DEFAULT_PARAMS, size: '2K' }, inputImageDataUrls: [] })).rejects.toThrow('model not allowed')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
