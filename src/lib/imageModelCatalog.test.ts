import { afterEach, describe, expect, it, vi } from 'vitest'
import bundled from './imageModelCatalog.json'
import { parseImageModelCatalog } from '../../shared/imageModelCatalog.mjs'

describe('presentation catalog validation', () => {
  it('imports exactly eight families and 27 lines while allowing presentation changes', () => {
    const catalog = structuredClone(bundled)
    catalog.families.reverse()
    catalog.families[0].label = '  新名字  '
    expect(parseImageModelCatalog(catalog)?.families[0].label).toBe('新名字')
    expect(catalog.families).toHaveLength(8)
    expect(catalog.families.flatMap(f => f.lines)).toHaveLength(27)
    expect(catalog.families.find(f => f.id === 'midjourney-v82')?.lines).toContainEqual({
      model: 'Midjourney-v8.2-Fast', label: '官转特价线路', shortLabel: '官转特价', visibleIn: { gallery: true, agent: true },
    })
  })

  it('migrates the previous presentation catalog and preserves its existing visibility choices', () => {
    const catalog = structuredClone(bundled)
    const nextFamily = catalog.families.find(family => family.id === 'nano-banana-3')!
    catalog.families = catalog.families.filter(family => family.id !== 'nano-banana-3')
    const pro = catalog.families.find(family => family.id === 'nano-banana-pro')!
    pro.label = 'Custom Pro label'
    pro.lines[0].visibleIn = { gallery: false, agent: true }

    const migrated = parseImageModelCatalog(catalog)!
    const migratedPro = migrated.families.find(family => family.id === 'nano-banana-pro')!
    expect(migratedPro.label).toBe('Custom Pro label')
    expect(migratedPro.lines[0].visibleIn).toEqual({ gallery: false, agent: true })
    expect(migrated.families.find(family => family.id === 'nano-banana-3')).toEqual(nextFamily)
  })

  it('migrates only the complete legacy 24-line catalog and preserves its presentation', () => {
    const catalog = structuredClone(bundled)
    catalog.families.reverse()
    for (const family of catalog.families) family.lines = family.lines.filter(line => line.model !== 'Midjourney-v8.2-Fast')
    catalog.families[0].label = '自定义 MJ'
    catalog.families.at(-1)!.lines.reverse()
    const t3 = catalog.families.flatMap(f => f.lines).find(l => l.model === 'nano-banana-pro-official-t3')!
    t3.label = '已有官方线路'; t3.shortLabel = '自定义'; t3.visibleIn = { gallery: false, agent: false }
    const normalized = parseImageModelCatalog(catalog)!
    expect(normalized.families[0]).toEqual({ ...catalog.families[0], lines: [...catalog.families[0].lines, {
      model: 'Midjourney-v8.2-Fast', label: '官转特价线路', shortLabel: '官转特价', visibleIn: { gallery: false, agent: false },
    }] })
    expect(normalized.families.slice(1)).toEqual(catalog.families.slice(1))
    expect(catalog.families.flatMap(f => f.lines)).toHaveLength(26)
    catalog.families.at(-1)!.lines.pop()
    expect(parseImageModelCatalog(catalog)).toBeNull()
  })

  it('rejects deletion, duplication, reassignment, unknown fields and invalid labels', () => {
    for (const mutate of [
      (c: typeof bundled) => { c.families.pop() },
      (c: typeof bundled) => { c.families[0].lines.pop() },
      (c: typeof bundled) => { c.families[0].lines[0].model = 'unknown-model' },
      (c: typeof bundled) => { c.families.find(f => f.id === 'midjourney-v82')!.lines = c.families.find(f => f.id === 'midjourney-v82')!.lines.filter(l => l.model !== 'Midjourney-全系列') },
      (c: typeof bundled) => { c.families[0].lines[0].model = c.families[0].lines[1].model },
      (c: typeof bundled) => { const a = c.families[0].lines[0]; c.families[0].lines[0] = c.families[1].lines[0]; c.families[1].lines[0] = a },
      (c: typeof bundled) => { Object.assign(c.families[0].lines[0], { providerRoute: 'unsafe' }) },
      (c: typeof bundled) => { c.families[0].label = 'bad\nlabel' },
      (c: typeof bundled) => { c.families[0].label = 'bad\u0085label' },
      (c: typeof bundled) => { c.families[0].label = 'x'.repeat(61) },
    ]) {
      const catalog = structuredClone(bundled); mutate(catalog)
      expect(parseImageModelCatalog(catalog)).toBeNull()
    }
  })

  it('requires an effective visible option in each scope', () => {
    const catalog = structuredClone(bundled)
    catalog.families.forEach(f => { f.visibleIn.agent = false })
    expect(parseImageModelCatalog(catalog)).toBeNull()
    catalog.families[0].visibleIn.agent = true
    catalog.families[0].lines.forEach(l => { l.visibleIn.agent = false })
    expect(parseImageModelCatalog(catalog)).toBeNull()
    catalog.families[0].lines[0].visibleIn.agent = true
    expect(parseImageModelCatalog(catalog)).not.toBeNull()
  })

  it.each(['gallery', 'agent'] as const)('keeps an effective legacy line visible in %s for installed older clients', scope => {
    const catalog = structuredClone(bundled)
    for (const family of catalog.families) {
      for (const line of family.lines) line.visibleIn[scope] = line.model === 'Midjourney-v8.2-Fast'
    }
    expect(parseImageModelCatalog(catalog)).toBeNull()
    catalog.families[0].lines[0].visibleIn[scope] = true
    catalog.families[0].visibleIn[scope] = false
    expect(parseImageModelCatalog(catalog)).toBeNull()
    catalog.families[0].visibleIn[scope] = true
    expect(parseImageModelCatalog(catalog)).not.toBeNull()
  })
})

describe('remote presentation catalog', () => {
  afterEach(() => vi.resetModules())
  it('loads from same site without user credentials and uses validated cache offline', async () => {
    const runtime = await import('./imageModelCatalog')
    const values = new Map<string, string>()
    const storage = { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k,v) } }
    const remote = structuredClone(bundled); remote.families.reverse()
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(remote)).mockRejectedValue(new Error('offline'))
    await runtime.loadImageModelCatalog({ protocol: 'https:', href: 'https://studio.test/gallery' }, storage, request)
    expect(request).toHaveBeenCalledWith(new URL('https://studio.test/image-model-catalog.json?catalogVersion=2'), expect.objectContaining({credentials:'omit',redirect:'error'}))
    await runtime.loadImageModelCatalog({ protocol: 'app:', href: 'app://local/index.html' }, storage, request)
    expect(request).toHaveBeenLastCalledWith(new URL('https://m.aittco.com/image-model-catalog.json?catalogVersion=2'), expect.anything())
    expect(runtime.imageModelCatalog.families[0].id).toBe('midjourney-v82')
    expect(runtime.imageModelCatalogIsCached).toBe(true)
    await runtime.loadImageModelCatalog({ protocol:'https:',href:'https://studio.test' }, undefined, request)
    expect(runtime.imageModelCatalog).toEqual(bundled)
  })

  it('rejects invalid remote and invalid cached data without replacing bundled defaults', async () => {
    const runtime = await import('./imageModelCatalog')
    await runtime.loadImageModelCatalog({protocol:'https:',href:'https://studio.test'}, {getItem:()=>'{"schemaVersion":2}',setItem:()=>{}}, vi.fn<typeof fetch>().mockResolvedValue(Response.json({families:[]})))
    expect(runtime.imageModelCatalog).toEqual(bundled)
  })

  it('uses legacy cached presentation offline with the new line hidden in both scopes', async () => {
    const runtime = await import('./imageModelCatalog')
    const legacy = structuredClone(bundled)
    const family = legacy.families.find(f => f.id === 'midjourney-v82')!
    family.lines = family.lines.filter(line => line.model !== 'Midjourney-v8.2-Fast')
    family.label = '缓存分组名称'
    await runtime.loadImageModelCatalog({ protocol: 'app:', href: 'app://local/index.html' }, {
      getItem: () => JSON.stringify(legacy), setItem: () => {},
    }, vi.fn<typeof fetch>().mockRejectedValue(new Error('offline')))
    expect(runtime.imageModelCatalogIsCached).toBe(true)
    expect(runtime.getCatalogLine('Midjourney-v8.2-Fast')).toMatchObject({
      family: { label: '缓存分组名称' }, line: { visibleIn: { gallery: false, agent: false } },
    })
  })

  it('applies shared names and ordering with separate scope visibility without changing model contracts or history', async () => {
    vi.resetModules()
    const runtime = await import('./imageModelCatalog')
    const remote = structuredClone(bundled)
    remote.families.reverse()
    const seedream = remote.families.find(f => f.id === 'seedream-v5.5')!
    seedream.label = '自定义名称'
    seedream.lines.reverse()
    seedream.lines[0].label = '新线路名'
    seedream.lines[0].shortLabel = '新简称'
    seedream.lines[0].visibleIn.gallery = false
    remote.families.find(f => f.id === 'gpt-image-2')!.visibleIn = {gallery:false,agent:false}
    remote.families.find(f => f.id === 'nano-banana-pro')!.visibleIn.agent = false
    await runtime.loadImageModelCatalog({protocol:'https:',href:'https://studio.test'},undefined,vi.fn<typeof fetch>().mockResolvedValue(Response.json(remote)))
    const selection = await import('./imageModelSelection')
    const models = await import('./bananaModels')
    expect(selection.getImageModelFamilies('gallery')[0].id).toBe('midjourney-v82')
    expect(selection.getImageModelFamilies('agent').some(f => f.id === 'nano-banana-pro')).toBe(false)
    expect(selection.getImageModelFamilies('gallery').find(f => f.id === seedream.id)?.lines.map(l => l.model)).toEqual(['seedream-v5.5'])
    expect(selection.getImageModelFamilies('agent').find(f => f.id === seedream.id)?.lines[0]).toMatchObject({model:'seedream-5.5', label:'新线路名'})
    expect(selection.getImageModelSelectionLabel('seedream-5.5')).toBe('自定义名称 · 新简称')
    expect(models.getBananaModelById('seedream-5.5')?.providerRoute).toBe('seedream-visionary-images')
    expect(models.getBananaModelCreditLabel('seedream-5.5')).toBe('3.75 💎/图')
    expect(models.getBananaModelById('seedream-5-pro')).toBeDefined()
    expect(selection.parseImageModelLineMemory('{"seedream-v5.5":"seedream-5.5"}')).toEqual({'seedream-v5.5':'seedream-5.5'})
    const profiles = await import('./apiProfiles')
    expect(profiles.normalizeAgentImageModel('nano-banana-pro')).toBe('nano-banana-pro')
    expect(profiles.normalizeAgentImageModel('seedream-5.5')).toBe('seedream-5.5')
    const settings = profiles.normalizeSettings({agentImageModel:'nano-banana-pro'})
    expect(profiles.restoreSavedImageSelections(settings).agentImageModel).toBe('Midjourney-全系列')
    expect(profiles.DEFAULT_SETTINGS.agentImageModel).toBe('Midjourney-全系列')
    expect(profiles.DEFAULT_SETTINGS.model).toBe('gemini-3-pro-image-preview')
    const custom = profiles.normalizeSettings({ model: 'seedream-5.5' })
    custom.profiles[0].provider = 'custom-test'
    expect(profiles.restoreSavedImageSelections(custom).profiles[0].model).toBe('seedream-5.5')
    const builtIn = profiles.normalizeSettings({ model: 'seedream-5.5' })
    expect(profiles.restoreSavedImageSelections(builtIn).profiles[0].model).toBe('seedream-v5.5')
    const hiddenMemory = selection.parseImageModelLineMemory('{"seedream-v5.5":"seedream-5.5"}')
    const visibleFamily = selection.getImageModelFamilies('gallery').find(f => f.id === seedream.id)!
    expect(selection.getPreferredImageModel(visibleFamily, hiddenMemory)).toBe('seedream-v5.5')
    expect(selection.rememberImageModelLine(hiddenMemory, 'seedream-v5.5', 'gallery')).toEqual(hiddenMemory)
    expect(selection.rememberImageModelLine(hiddenMemory, 'seedream-v5.5')).toEqual({'seedream-v5.5':'seedream-v5.5'})
    const portal = profiles.mergePortalProfile({}, {baseUrl:'https://example.test/v1',key:'test-placeholder'})
    expect(portal.model).toBe('gemini-3-pro-image-preview')
    expect(portal.agentImageModel).toBe('Midjourney-全系列')
  })
})
