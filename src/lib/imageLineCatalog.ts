import bundledJson from './imageLineCatalog.json'
import { SIZE_TIERS, type SizeTier } from './size'

type LineRoute = 'banana-t3-images' | 'gemini-native' | 'visionary-images'
type ImageLineSize = { requestModel: string; credits: number }
type ImageCatalogLine = {
  model: string
  lineLabel: string
  lineShortLabel: string
  providerRoute: LineRoute
  sizes: Record<SizeTier, ImageLineSize>
}
const familyIds = ['nano-banana-pro', 'nano-banana-2.1'] as const
type ImageCatalogFamily = typeof familyIds[number]
type ImageLineCatalog = { schemaVersion: 1; lines: (ImageCatalogLine & { familyId: ImageCatalogFamily })[] }

const routes = new Set<string>(['banana-t3-images', 'gemini-native', 'visionary-images'])
const familyByModel = new Map(bundledJson.lines.map(line => [line.model, line.familyId]))
const legacyFamily = 'nano-banana-pro'
const legacyLineCount = bundledJson.lines.filter(line => line.familyId === legacyFamily).length
const catalogPath = '/image-line-catalog.json'
const cacheKey = 'image-line-catalog:v1'
const modelPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isLabel(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 60
}

function isCatalogLine(value: unknown): value is ImageCatalogLine {
  if (!isRecord(value) || typeof value.model !== 'string' || !familyByModel.has(value.model)
    || !isLabel(value.lineLabel) || !isLabel(value.lineShortLabel)
    || typeof value.providerRoute !== 'string' || !routes.has(value.providerRoute)
    || !isRecord(value.sizes)) return false

  const sizes = value.sizes
  return SIZE_TIERS.every(tier => {
    const size = sizes[tier]
    return isRecord(size) && typeof size.requestModel === 'string' && modelPattern.test(size.requestModel)
      && typeof size.credits === 'number' && Number.isFinite(size.credits) && size.credits >= 0
  })
}

export function parseImageLineCatalog(value: unknown): ImageLineCatalog | null {
  if (!isRecord(value) || value.schemaVersion !== 1 || !Array.isArray(value.lines)
    || !value.lines.every(isCatalogLine)
    || new Set(value.lines.map(line => line.model)).size !== value.lines.length) return null

  // An older published catalog can still configure Pro. The new family comes from the bundled catalog.
  const legacy = value.lines.length === legacyLineCount && value.lines.every(line => familyByModel.get(line.model) === legacyFamily)
  const lines: ImageCatalogLine[] = [...value.lines]
  if (legacy) {
    for (const line of bundledJson.lines) {
      if (line.familyId !== legacyFamily && isCatalogLine(line)) lines.push(line)
    }
  }
  if (lines.length !== familyByModel.size) return null

  const ordered = familyIds.flatMap(familyId => lines.filter(line => familyByModel.get(line.model) === familyId)
    .map(line => ({ ...line, familyId })))
  return ordered.length === lines.length ? { schemaVersion: 1, lines: ordered } : null
}

const parsedBundledCatalog = parseImageLineCatalog(bundledJson)
if (!parsedBundledCatalog) throw new Error('Invalid bundled image line catalog')
const bundledCatalog: ImageLineCatalog = parsedBundledCatalog

// Load once, before the app and its model registry are initialized.
export let imageLineCatalog = bundledCatalog
export let imageLineCatalogIsCached = false

export async function loadImageLineCatalog(
  location: Pick<Location, 'protocol' | 'href'>,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
  request: typeof fetch = fetch,
) {
  const base = location.protocol === 'app:' ? 'https://m.aittco.com' : location.href
  try {
    const response = await request(new URL(catalogPath, base), {
      credentials: 'omit', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(1200),
    })
    const catalog = response.ok ? parseImageLineCatalog(await response.json()) : null
    if (catalog) {
      imageLineCatalog = catalog
      imageLineCatalogIsCached = false
      try { storage?.setItem(cacheKey, JSON.stringify(catalog)) } catch { /* Storage is optional. */ }
      return
    }
  } catch { /* Use the last valid catalog when the service is unavailable. */ }

  let cached: ImageLineCatalog | null = null
  try { cached = parseImageLineCatalog(JSON.parse(storage?.getItem(cacheKey) ?? 'null')) } catch { /* Cache is optional. */ }
  imageLineCatalog = cached ?? bundledCatalog
  imageLineCatalogIsCached = cached !== null
}
