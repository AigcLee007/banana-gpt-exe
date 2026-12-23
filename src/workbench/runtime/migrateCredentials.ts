import type { WorkbenchBridge } from './contracts'

type Candidate = {
  id?: string
  provider?: string
  locked?: boolean
  apiKey?: string
  baseUrl?: string
}
type Settings = Candidate & { activeProfileId?: string; profiles?: Candidate[] }
type Audit = { withKey: number; site: number; legacyPrompts: number; unreadable: boolean }
const empty = (): Audit => ({ withKey: 0, site: 0, legacyPrompts: 0, unreadable: false })

// No provider inference, custom paths, userinfo, query strings or untrusted origins.
export function isSiteUrl(url: unknown) {
  return typeof url === 'string' && /^https:\/\/vip\.aittco\.com(?::443)?(?:\/v1)?\/?$/i.test(url.trim())
}
function eligible(profile: Candidate) {
  return (
    profile.provider === 'openai' &&
    !profile.locked &&
    isSiteUrl(profile.baseUrl) &&
    typeof profile.apiKey === 'string' &&
    /^[!-~]{1,8192}$/.test(profile.apiKey.trim())
  )
}
function selected(settings: Settings) {
  if (settings.locked || !settings.activeProfileId || settings.activeProfileId === 'portal-managed' ||
      (settings.provider && settings.provider !== 'openai') || !isSiteUrl(settings.baseUrl)) return
  const matches = settings.profiles?.filter((item) => item.id === settings.activeProfileId)
  if (matches?.length !== 1) return
  const profile = matches[0]
  if (eligible(profile) && settings.apiKey === profile.apiKey) return profile
}

export function canReuseProfile(settings: Settings) {
  return Boolean(selected(settings))
}

export async function reuseProfile(settings: Settings, bridge: Pick<WorkbenchBridge, 'importProfile'>) {
  const profile = selected(settings)
  if (!profile?.apiKey) throw Error('PROFILE_UNAVAILABLE')
  return bridge.importProfile(profile.apiKey.trim())
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// This scan runs before Zustand hydration. Only counts survive initialization.
export function auditLegacySettings(storage?: Pick<Storage, 'getItem'>): Audit {
  const result = empty()
  if (!storage) return { ...result, unreadable: true }
  try {
    const raw = storage.getItem('gpt-image-playground')
    if (raw === null) return result
    const state: unknown = JSON.parse(raw)?.state
    if (!record(state)) throw Error()
    const settings = state.settings ?? {}
    if (!record(settings)) throw Error()
    const profiles = settings.profiles ?? []
    if (!Array.isArray(profiles)) throw Error()
    let mirrored = false
    for (const profile of profiles) {
      if (!record(profile)) throw Error()
      if (!profile.apiKey) continue
      if (typeof profile.apiKey !== 'string') throw Error()
      if (!profile.apiKey.trim()) continue
      result.withKey++
      if (eligible(profile)) result.site++
      if (profile.id === settings.activeProfileId && profile.apiKey === settings.apiKey) mirrored = true
    }
    if (settings.apiKey && !mirrored) {
      if (typeof settings.apiKey !== 'string') throw Error()
      if (settings.apiKey.trim()) {
        result.withKey++
        if (!profiles.length && !settings.locked && isSiteUrl(settings.baseUrl)) result.site++
      }
    }
    if (Array.isArray(state.dismissedCodexCliPrompts)) {
      result.legacyPrompts = state.dismissedCodexCliPrompts.filter(
        (entry) => typeof entry === 'string' && /[\r\n]/.test(entry),
      ).length
    }
    return result
  } catch {
    return { ...empty(), unreadable: true }
  }
}

let startup: Audit | undefined

export function preflightCredentials(storage?: Pick<Storage, 'getItem'>) {
  startup = auditLegacySettings(storage)
}

export const startupAudit = () => startup
