import bundled from './imageModelCatalog.json'
import { parseImageModelCatalog, type CatalogScope, type ImageModelCatalog } from '../../shared/imageModelCatalog.mjs'
export type { CatalogScope, ImageModelCatalog } from '../../shared/imageModelCatalog.mjs'

const parsed = parseImageModelCatalog(bundled)
if (!parsed) throw new Error('Invalid bundled image model catalog')
const bundledCatalog: ImageModelCatalog = parsed
const cacheKey = 'image-model-catalog:v1'

// Initialized before the application imports its registry. Existing tasks retain their actual model IDs.
export let imageModelCatalog = bundledCatalog
export let imageModelCatalogIsCached = false

export async function loadImageModelCatalog(
  location: Pick<Location, 'protocol' | 'href'>,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
  request: typeof fetch = fetch,
) {
  try {
    const base = location.protocol === 'app:' ? 'https://m.aittco.com' : location.href
    const response = await request(new URL('/image-model-catalog.json?catalogVersion=2', base), {
      credentials: 'omit', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(1500),
    })
    const catalog = response.ok ? parseImageModelCatalog(await response.json()) : null
    if (catalog) {
      imageModelCatalog = catalog
      imageModelCatalogIsCached = false
      try { storage?.setItem(cacheKey, JSON.stringify(catalog)) } catch { /* Optional cache. */ }
      return
    }
  } catch { /* Offline or incompatible deployments use a validated fallback. */ }
  let cached: ImageModelCatalog | null = null
  try { cached = parseImageModelCatalog(JSON.parse(storage?.getItem(cacheKey) ?? 'null')) } catch { /* Optional cache. */ }
  imageModelCatalog = cached ?? bundledCatalog
  imageModelCatalogIsCached = cached !== null
}

export function getCatalogLine(model: string) {
  for (const family of imageModelCatalog.families) {
    const line = family.lines.find(line => line.model === model)
    if (line) return { family, line }
  }
}

export function isCatalogModelVisible(model: string, scope: CatalogScope) {
  const entry = getCatalogLine(model)
  return Boolean(entry?.family.visibleIn[scope] && entry.line.visibleIn[scope])
}

export function getCatalogModelOrder(model: string) {
  return imageModelCatalog.families.flatMap(family => family.lines).findIndex(line => line.model === model)
}
