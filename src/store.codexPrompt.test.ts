// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { createDefaultOpenAIProfile, normalizeSettings } from './lib/apiProfiles'
import { getPersistedState, showCodexCliPrompt, useStore } from './store'

describe('Codex CLI prompt dismissals', () => {
  const profile = createDefaultOpenAIProfile({ id: 'first', apiKey: 'fixture-secret', codexCli: false })
  const second = { ...profile, id: 'second' }
  const settings = normalizeSettings({ profiles: [profile, second] })
  const legacy = profile.baseUrl + '\n' + profile.apiKey

  it('remembers cancellation across key rotation but separates profiles sharing credentials', () => {
    useStore.setState({ settings, dismissedCodexCliPrompts: [] })
    showCodexCliPrompt()
    useStore.getState().confirmDialog!.cancelAction!()
    expect(useStore.getState().dismissedCodexCliPrompts).toEqual(['first'])
    useStore.setState({ confirmDialog: null, settings: normalizeSettings({ profiles: [{ ...profile, apiKey: 'rotated' }, second] }) })
    showCodexCliPrompt()
    expect(useStore.getState().confirmDialog).toBeNull()
    useStore.setState({ settings: { ...settings, activeProfileId: second.id } })
    showCodexCliPrompt()
    expect(useStore.getState().confirmDialog).toBeTruthy()
  })

  it.each([2, 3])('drops legacy secrets and unknown IDs when hydrating version %i', async version => {
    const state = { settings, dismissedCodexCliPrompts: [legacy, 'second', 'deleted', null] }
    localStorage.setItem('gpt-image-playground', JSON.stringify({ version, state }))
    await useStore.persist.rehydrate()
    expect(useStore.getState().dismissedCodexCliPrompts).toEqual(['second'])
    expect(useStore.getState().settings.profiles.map(p => p.id)).toEqual(['first', 'second'])
    if (version === 2) expect(JSON.parse(localStorage.getItem('gpt-image-playground')!).state.dismissedCodexCliPrompts).toEqual(['second'])
  })

  it('filters stale prompt entries before writing managed settings', () => {
    const managed = normalizeSettings({ profiles: [{ ...profile, locked: true }] })
    const saved = getPersistedState({ ...useStore.getState(), settings: managed, dismissedCodexCliPrompts: [legacy, 'first'] })
    expect(JSON.stringify(saved)).not.toContain(profile.apiKey)
    expect(saved.dismissedCodexCliPrompts).toEqual(['first'])
  })
})
