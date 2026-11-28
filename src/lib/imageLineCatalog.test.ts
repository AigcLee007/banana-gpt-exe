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
    expect(parsed?.lines[0].sizes['4K'].credits).toBe(16)
    expect(parsed?.lines.slice(4).map(line => line.model)).toEqual([
      'nano-banana-2.1-T3', 'nano-banana-2.1-better', 'nano-banana-2.1-L', 'nano-banana-2.1-V',
    ])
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
    expect(imageLineCatalog.lines[0].sizes['4K'].credits).toBe(16)
    await loadImageLineCatalog(desktop, storage, request)
    expect(request).toHaveBeenLastCalledWith(new URL('https://m.aittco.com/image-line-catalog.json'), expect.objectContaining({ credentials: 'omit' }))
    expect(imageLineCatalog.lines[0].sizes['4K'].credits).toBe(16)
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
})
