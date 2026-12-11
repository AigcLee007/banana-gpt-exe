import defaults from '../src/lib/imageModelCatalog.json' with { type: 'json' }

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const keys = (value, names) => record(value) && Object.keys(value).length === names.length && names.every(key => Object.hasOwn(value, key))
const label = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 60 && !/\p{Cc}/u.test(value)
const visibility = value => keys(value, ['gallery', 'agent']) && typeof value.gallery === 'boolean' && typeof value.agent === 'boolean'
const identities = new Map(defaults.families.map(family => [family.id, new Set(family.lines.map(line => line.model))]))
const fastFamilyId = 'midjourney-v82'
const fastModel = 'Midjourney-v8.2-Fast'
const fastDefault = defaults.families.find(family => family.id === fastFamilyId).lines.find(line => line.model === fastModel)
const nanoBanana3FamilyId = 'nano-banana-3'
const nanoBanana3Default = defaults.families.find(family => family.id === nanoBanana3FamilyId)

// Presentation only: identities, protocols, prices and capabilities cannot be changed here.
export function parseImageModelCatalog(value) {
  const hasNanoBanana3 = Array.isArray(value?.families) && value.families.some(family => family?.id === nanoBanana3FamilyId)
  if (!keys(value, ['schemaVersion', 'families']) || value.schemaVersion !== 1 || !Array.isArray(value.families)
    || value.families.length !== identities.size - (hasNanoBanana3 ? 0 : 1)) return null
  const seen = new Set()
  const families = []
  for (const family of value.families) {
    if (!keys(family, ['id', 'label', 'visibleIn', 'lines']) || !identities.has(family.id) || seen.has(family.id)
      || !label(family.label) || !visibility(family.visibleIn) || !Array.isArray(family.lines)) return null
    seen.add(family.id)
    const allowed = identities.get(family.id)
    const legacy = family.id === fastFamilyId && family.lines.length === allowed.size - 1
    if (family.lines.length !== allowed.size && !legacy) return null
    const models = new Set()
    const lines = []
    for (const line of family.lines) {
      if (!keys(line, ['model', 'label', 'shortLabel', 'visibleIn']) || !allowed.has(line.model) || models.has(line.model)
        || !label(line.label) || !label(line.shortLabel) || !visibility(line.visibleIn)) return null
      models.add(line.model)
      lines.push({ model: line.model, label: line.label.trim(), shortLabel: line.shortLabel.trim(), visibleIn: { ...line.visibleIn } })
    }
    // Only the prior complete catalog may be upgraded. Never make a newly added line visible on an existing installation.
    if (legacy) {
      if (models.has(fastModel) || [...allowed].some(model => model !== fastModel && !models.has(model))) return null
      lines.push({ ...fastDefault, visibleIn: { gallery: false, agent: false } })
    }
    families.push({ id: family.id, label: family.label.trim(), visibleIn: { ...family.visibleIn }, lines })
  }
  if (!hasNanoBanana3) families.push(structuredClone(nanoBanana3Default))
  // The legacy projection remains usable by clients that do not know Fast or Nano Banana 3.
  if (!['gallery', 'agent'].every(scope => families.some(family => family.visibleIn[scope]
    && family.lines.some(line => line.model !== fastModel && line.model !== 'gemini-nano-banana-3-offical'
      && line.model !== 'gemini-nano-banana-3' && line.visibleIn[scope])))) return null
  return { schemaVersion: 1, families }
}
