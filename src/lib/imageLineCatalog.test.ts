import { describe, expect, it, vi } from 'vitest'
import bundled from './imageLineCatalog.json'
import { imageLineCatalog, loadImageLineCatalog, parseImageLineCatalog } from './imageLineCatalog'

const web = { protocol: 'https:', href: 'https://studio.example/gallery' }
const desktop = { protocol: 'app:', href: 'app://local/index.html' }

function updatedCatalog() {
  const catalog = structuredClone(bundled)
  catalog.lines[0].sizes['4K'].credits = 16
  return catalog
}

describe('image line catalog', () => {
  it('retains remote Pro settings and supplies the new family when reading a Pro-only catalog', () => {
    const remote = updatedCatalog()
    const legacy = { ...remote, lines: remote.lines.slice(0, 4).map(({ familyId: _familyId, ...line }) => line) }
    const parsed = parseImageLineCatalog(legacy)
    expect(parsed?.lines[0].sizes['4K']?.credits).toBe(16)
    expect(parsed?.lines.slice(4).map(line => line.model)).toEqual([
      'nano-banana-2.1-T3', 'nano-banana-2.1-better', 'nano-banana-2.1-L', 'nano-banana-2.1-V',
      'gemini-nano-banana-3-offical', 'gemini-nano-banana-3',
    ])
  })

  it('declares Nano Banana 3 prices in credits for both lines and all size tiers', () => {
    expect(bundled.lines.filter(line => line.familyId === 'nano-banana-3')).toEqual([
      {
        model: 'gemini-nano-banana-3-offical', familyId: 'nano-banana-3',
        lineLabel: '官转线路', lineShortLabel: '官转', providerRoute: 'gemini-native',
        geminiPluginPrefix: 'nano-banana',
        sizes: {
          '1K': { requestModel: 'gemini-nano-banana-3-offical', credits: 6.25 },
          '2K': { requestModel: 'gemini-nano-banana-3-offical', credits: 6.25 },
          '4K': { requestModel: 'gemini-nano-banana-3-offical', credits: 7.5 },
          '8K': { requestModel: 'gemini-nano-banana-3-offical', credits: 12.5 },
        },
      },
      {
        model: 'gemini-nano-banana-3', familyId: 'nano-banana-3',
        lineLabel: '稳定线路', lineShortLabel: '稳定', providerRoute: 'gemini-native',
        geminiPluginPrefix: 'routek-banana3',
        sizes: {
          '1K': { requestModel: 'gemini-nano-banana-3', credits: 3.75 },
          '2K': { requestModel: 'gemini-nano-banana-3', credits: 4.375 },
          '4K': { requestModel: 'gemini-nano-banana-3', credits: 5 },
          '8K': { requestModel: 'gemini-nano-banana-3', credits: 6.25 },
        },
      },
    ])
  })

  it('fills missing Nano Banana 3 prices in downloaded catalogs without replacing configured prices', () => {
    const remote = structuredClone(bundled)
    const official = remote.lines.find(line => line.model === 'gemini-nano-banana-3-offical')!
    const stable = remote.lines.find(line => line.model === 'gemini-nano-banana-3')!
    for (const line of [official, stable]) {
      for (const size of Object.values(line.sizes)) if (size) delete size.credits
    }
    official.sizes['2K']!.credits = 9

    const parsed = parseImageLineCatalog(remote)!
    const parsedOfficial = parsed.lines.find(line => line.model === official.model)!
    const parsedStable = parsed.lines.find(line => line.model === stable.model)!
    expect(['1K', '2K', '4K', '8K'].map(size => parsedOfficial.sizes[size as '1K' | '2K' | '4K' | '8K']?.credits))
      .toEqual([6.25, 9, 7.5, 12.5])
    expect(['1K', '2K', '4K', '8K'].map(size => parsedStable.sizes[size as '1K' | '2K' | '4K' | '8K']?.credits))
      .toEqual([3.75, 4.375, 5, 6.25])
  })

  it('migrates the previous client-default stable 2K price in cached catalogs', () => {
    const previousCache = structuredClone(bundled)
    const stable = previousCache.lines.find(line => line.model === 'gemini-nano-banana-3')!
    stable.sizes['2K']!.credits = 3.75

    expect(parseImageLineCatalog(previousCache)?.lines.find(line => line.model === stable.model)?.sizes['2K']?.credits)
      .toBe(4.375)
  })

  it('rejects incomplete and unsupported configurations as a whole', () => {
    expect(parseImageLineCatalog({ ...bundled, schemaVersion: 2 })).toBeNull()
    expect(parseImageLineCatalog({ ...bundled, lines: bundled.lines.slice(1) })).toBeNull()
    expect(parseImageLineCatalog({ ...bundled, lines: [...bundled.lines.slice(1), bundled.lines[1]] })).toBeNull()
    const catalog = updatedCatalog()
    catalog.lines[0].sizes['4K'].requestModel = 'https://another.example/model'
    expect(parseImageLineCatalog(catalog)).toBeNull()
  })

  it('loads without credentials and restores the last valid catalog on a failed refresh', async () => {
    const cache = new Map<string, string>()
    const storage = { getItem: (key: string) => cache.get(key) ?? null, setItem: (key: string, value: string) => { cache.set(key, value) } }
    const remote = updatedCatalog()
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(remote))
      .mockResolvedValueOnce(Response.json({ schemaVersion: 2, lines: [] }))
      .mockRejectedValueOnce(new Error('offline'))
    await loadImageLineCatalog(web, storage, request)
    expect(request).toHaveBeenCalledWith(new URL('https://studio.example/image-line-catalog.json'), expect.objectContaining({ credentials: 'omit' }))
    expect(imageLineCatalog.lines[0].sizes['4K']?.credits).toBe(16)
    await loadImageLineCatalog(desktop, storage, request)
    expect(request).toHaveBeenLastCalledWith(new URL('https://m.aittco.com/image-line-catalog.json'), expect.objectContaining({ credentials: 'omit' }))
    expect(imageLineCatalog.lines[0].sizes['4K']?.credits).toBe(16)
    await loadImageLineCatalog(web, undefined, request)
    expect(imageLineCatalog).toEqual(bundled)
  })

  it('uses the downloaded price and request model when initializing the registry', async () => {
    vi.resetModules()
    const runtime = await import('./imageLineCatalog')
    const remote = updatedCatalog()
    remote.lines[0].sizes['4K'].requestModel = 'nano-banana-pro-T3-4K-next'
    await runtime.loadImageLineCatalog(web, undefined, vi.fn<typeof fetch>().mockResolvedValue(Response.json(remote)))

    const registry = await import('./bananaModels')
    expect(registry.getBananaRequestModel('nano-banana-pro-official-t3', '4K')).toBe('nano-banana-pro-T3-4K-next')
    expect(registry.getBananaModelCreditLabel('nano-banana-pro-official-t3', '4K')).toBe('16.0 💎')
  })

  it('resolves the Nano Banana 3 8K request model and configured prices', async () => {
    vi.resetModules()
    const registry = await import('./bananaModels')
    expect(registry.getBananaRequestModel('gemini-nano-banana-3', '8K' as never)).toBe('gemini-nano-banana-3')
    expect(registry.getBananaModelCreditLabel('gemini-nano-banana-3-offical', '1K')).toBe('6.25 💎')
    expect(registry.getBananaModelCreditLabel('gemini-nano-banana-3-offical', '4K')).toBe('7.5 💎')
    expect(registry.getBananaModelCreditLabel('gemini-nano-banana-3-offical', '8K' as never)).toBe('12.5 💎')
    expect(registry.getBananaModelCreditLabel('gemini-nano-banana-3', '2K')).toBe('4.375 💎')
    expect(registry.getBananaModelCreditLabel('gemini-nano-banana-3', '4K')).toBe('5.0 💎')
    expect(registry.getBananaModelCreditLabel('gemini-nano-banana-3', '8K' as never)).toBe('6.25 💎')
  })
})
