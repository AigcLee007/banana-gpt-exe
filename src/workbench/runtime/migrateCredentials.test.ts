import { expect, it, vi } from 'vitest'
import { auditLegacySettings, canReuseProfile, reuseProfile } from './migrateCredentials'

const apiKey = 'offline-test-key'
const baseUrl = 'https://vip.aittco.com'
const profile = { id: 'a', provider: 'openai', baseUrl, apiKey }
const settings = { activeProfileId: 'a', baseUrl, apiKey, profiles: [profile] }
function storage(state: unknown) {
  return { getItem: vi.fn(() => JSON.stringify({ state, version: 2 })), setItem: vi.fn() }
}

it('counts legacy single keys and profile mirrors without returning credentials or modifying the source', () => {
  const old = storage({ settings: { baseUrl, apiKey } })
  expect(auditLegacySettings(old)).toMatchObject({ withKey: 1, site: 1 })
  const source = storage({
    settings: {
      ...settings,
      profiles: [
        profile,
        { ...profile, id: 'b', locked: true },
        { ...profile, id: 'c', baseUrl: 'https://example.test' },
      ],
    },
    dismissedCodexCliPrompts: [baseUrl + '\n' + apiKey, 'b'],
  })
  const audit = auditLegacySettings(source)
  expect(audit).toEqual({ withKey: 3, site: 1, legacyPrompts: 1, unreadable: false })
  expect(source.getItem).toHaveBeenCalledWith('gpt-image-playground')
  expect(source.setItem).not.toHaveBeenCalled()
  expect(JSON.stringify(audit)).not.toContain(apiKey)
})
it('counts a mismatched top-level key separately, never implicitly choosing one', () => {
  const conflict = { ...settings, apiKey: 'different' }
  expect(auditLegacySettings(storage({ settings: conflict }))).toMatchObject({ withKey: 2 })
  expect(canReuseProfile(conflict)).toBe(false)
})
it('reports invalid or blocked storage without surfacing the original data', () => {
  for (const source of [
    { getItem: () => '{' + apiKey },
    {
      getItem: () => {
        throw Error(apiKey)
      },
    },
    storage({ settings: { profiles: [null] } }),
  ]) {
    expect(auditLegacySettings(source).unreadable).toBe(true)
  }
  expect(auditLegacySettings({ getItem: () => null }).unreadable).toBe(false)
})
it('only submits the selected site credential through the fixed bridge on explicit request', async () => {
  const connect = vi.fn()
  expect(canReuseProfile(settings)).toBe(true)
  expect(connect).not.toHaveBeenCalled()
  await reuseProfile(settings, { importProfile: connect })
  expect(connect).toHaveBeenCalledWith(apiKey)
})
it.each([
  { locked: true },
  { provider: 'fal' },
  { provider: 'custom' },
  { baseUrl: 'https://vip.aittco.com.example.org' },
  { baseUrl: 'https://user@vip.aittco.com' },
  { baseUrl: 'https://vip.aittco.com/custom' },
  { baseUrl: 'http://vip.aittco.com' },
  { apiKey: ' ' },
  { apiKey: 'invalid\nkey' },
])('refuses an ineligible profile %#', async (patch) => {
  const candidate = { ...profile, ...patch }
  const input = { ...settings, apiKey: candidate.apiKey, baseUrl: candidate.baseUrl, profiles: [candidate] }
  const connect = vi.fn()
  await expect(reuseProfile(input, { importProfile: connect })).rejects.toThrow('PROFILE_UNAVAILABLE')
  expect(connect).not.toHaveBeenCalled()
})
it('rejects duplicate or missing active identities and accepts the versioned site base', () => {
  expect(canReuseProfile({ ...settings, profiles: [profile, profile] })).toBe(false)
  expect(canReuseProfile({ ...settings, activeProfileId: 'missing' })).toBe(false)
  expect(canReuseProfile({ ...settings, provider: 'custom' })).toBe(false)
  expect(canReuseProfile({ ...settings, activeProfileId: 'portal-managed', profiles: [{ ...profile, id: 'portal-managed' }] })).toBe(false)
  expect(canReuseProfile({ ...settings, profiles: [{ ...profile, baseUrl: baseUrl + '/v1/' }] })).toBe(true)
})
