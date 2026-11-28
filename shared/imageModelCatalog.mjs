import defaults from '../src/lib/imageModelCatalog.json' with { type: 'json' }

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const keys = (value, names) => record(value) && Object.keys(value).length === names.length && names.every(key => Object.hasOwn(value, key))
const label = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 60 && !/\p{Cc}/u.test(value)
const visibility = value => keys(value, ['gallery', 'agent']) && typeof value.gallery === 'boolean' && typeof value.agent === 'boolean'
const identities = new Map(defaults.families.map(family => [family.id, new Set(family.lines.map(line => line.model))]))

// Presentation only: identities, protocols, prices and capabilities cannot be changed here.
export function parseImageModelCatalog(value) {
  if (!keys(value, ['schemaVersion', 'families']) || value.schemaVersion !== 1 || !Array.isArray(value.families)
    || value.families.length !== identities.size) return null
  const seen = new Set()
  const families = []
  for (const family of value.families) {
    if (!keys(family, ['id', 'label', 'visibleIn', 'lines']) || !identities.has(family.id) || seen.has(family.id)
      || !label(family.label) || !visibility(family.visibleIn) || !Array.isArray(family.lines)) return null
    seen.add(family.id)
    const allowed = identities.get(family.id)
    if (family.lines.length !== allowed.size) return null
    const models = new Set()
    const lines = []
    for (const line of family.lines) {
      if (!keys(line, ['model', 'label', 'shortLabel', 'visibleIn']) || !allowed.has(line.model) || models.has(line.model)
        || !label(line.label) || !label(line.shortLabel) || !visibility(line.visibleIn)) return null
      models.add(line.model)
      lines.push({ model: line.model, label: line.label.trim(), shortLabel: line.shortLabel.trim(), visibleIn: { ...line.visibleIn } })
    }
    families.push({ id: family.id, label: family.label.trim(), visibleIn: { ...family.visibleIn }, lines })
  }
  if (!['gallery', 'agent'].every(scope => families.some(family => family.visibleIn[scope] && family.lines.some(line => line.visibleIn[scope])))) return null
  return { schemaVersion: 1, families }
}
