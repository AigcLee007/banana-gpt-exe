import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDefaultOpenAIProfile, normalizeSettings } from './lib/apiProfiles'

const entries = new Map<string, string>()
const storage = {
  getItem: (key: string) => entries.get(key) ?? null,
  setItem: (key: string, value: string) => { entries.set(key, value) },
  removeItem: (key: string) => { entries.delete(key) },
}
let store: typeof import('./store')
let initial: ReturnType<typeof import('./store')['useStore']['getState']>

beforeAll(async () => {
  // Zustand reads window.localStorage while the store module initializes.
  vi.stubGlobal('window', { localStorage: storage })
  store = await import('./store')
  initial = store.useStore.getState()
})
afterAll(() => vi.unstubAllGlobals())
beforeEach(() => {
  entries.clear()
  const profile = { ...createDefaultOpenAIProfile(), apiMode: 'responses' as const }
  store.useStore.setState({
    ...initial,
    settings: normalizeSettings({ ...initial.settings, profiles: [profile], activeProfileId: profile.id,
      persistInputOnRestart: true, agentPersistInputOnRestart: true }),
    appMode: 'agent',
    activeAgentConversationId: 'conversation',
    agentConversations: [{ id: 'conversation', title: 'Conversation', createdAt: 1, updatedAt: 1, rounds: [], messages: [] }],
    prompt: '', inputImages: [], agentInputDrafts: {},
    galleryInputDraft: { prompt: 'Gallery only', inputImages: [], maskDraft: null, maskEditorImageId: null },
  })
})

async function reloadPersistedState() {
  const saved = storage.getItem('gpt-image-playground')!
  store.useStore.setState({ ...initial })
  storage.setItem('gpt-image-playground', saved)
  await store.useStore.persist.rehydrate()
}

describe('workspace input hydration through actual Zustand persistence', () => {
  it('hands off a workbench prompt without reusing an empty conversation with a draft', () => {
    const state = store.useStore.getState()
    state.setPrompt('unfinished')
    state.setAppMode('gallery')
    state.setAppMode('agent')
    state.createAgentDraft('new prompt')
    const next = store.useStore.getState()
    expect(next.activeAgentConversationId).not.toBe('conversation')
    expect(next.prompt).toBe('new prompt')
    expect(next.agentConversations).toHaveLength(2)
    next.setActiveAgentConversationId('conversation')
    expect(store.useStore.getState().prompt).toBe('unfinished')
    next.setAppMode('gallery')
    expect(store.useStore.getState().prompt).toBe('Gallery only')
  })

  it('preserves favorites, pending work and Agent branches across legacy mode changes', () => {
    const { params, agentConversations, setAppMode } = store.useStore.getState()
    const common = { prompt: 'scene', params, inputImageIds: [], error: null, createdAt: 1 }
    const tasks: import('./types').TaskRecord[] = [
      { ...common, id: 'saved', sourceMode: 'agent', agentRoundId: 'left', isFavorite: true,
        status: 'done', outputImages: ['asset'], finishedAt: 2, elapsed: 1 },
      { ...common, id: 'pending', sourceMode: 'gallery', apiModel: 'Midjourney v8.2-High',
        midjourney: { taskId: 'remote', phase: 'polling', recoverable: true },
        status: 'running', outputImages: [], finishedAt: null, elapsed: null },
    ]
    const rounds = ['root', 'left', 'right'].map((id, index) => ({
      id, index, prompt: id, userMessageId: 'message-' + id, parentRoundId: index ? 'root' : null,
      inputImageIds: [], outputTaskIds: id === 'left' ? ['saved'] : [],
      status: 'done' as const, error: null, createdAt: 1, finishedAt: 2,
    }))
    const conversation = { ...agentConversations[0], rounds, activeRoundId: 'right' }
    store.useStore.setState({ tasks, agentConversations: [conversation] })
    const expected = structuredClone({ tasks, agentConversations: [conversation] })
    for (const mode of ['gallery', 'video', 'agent'] as const) {
      setAppMode(mode)
      expect(store.useStore.getState()).toMatchObject({ appMode: mode, ...expected })
    }
  })

  it('rehydrates gallery masks and video draft references under separate storage keys', async () => {
    const { useVideoStore } = await import('./videoStore')
    const video = useVideoStore.getState()
    const { setAppMode, setPrompt, addInputImage, setMaskDraft, settings } = store.useStore.getState()
    const maskDraft = { targetImageId: 'image', maskDataUrl: 'data:image/png;base64,AA==', updatedAt: 1 }
    setPrompt('Agent only')
    setAppMode('gallery')
    addInputImage({ id: 'image', dataUrl: 'data:image/png;base64,AQ==' })
    setMaskDraft(maskDraft)
    setAppMode('video')
    const draft = { prompt: 'Video only', firstFrameId: 'frame', model: 'grok-imagine-video-1.5' }
    useVideoStore.setState({ ...draft, preferences: { ...video.preferences, persistDraft: true } })
    const saved = storage.getItem('video-workbench-draft')!
    useVideoStore.setState(video)
    storage.setItem('video-workbench-draft', saved)
    await useVideoStore.persist.rehydrate()
    await reloadPersistedState()
    expect(useVideoStore.getState()).toMatchObject(draft)
    expect(store.useStore.getState()).toMatchObject({
      appMode: 'video', settings: { activeProfileId: settings.activeProfileId },
    })
    setAppMode('gallery')
    expect(store.useStore.getState()).toMatchObject({
      prompt: 'Gallery only', inputImages: [{ id: 'image', dataUrl: '' }], maskDraft,
    })
    setAppMode('agent')
    expect(store.useStore.getState().prompt).toBe('Agent only')
  })

  it('keeps a modern empty Agent draft separate from a persisted Gallery draft', async () => {
    await reloadPersistedState()
    store.useStore.getState().setAppMode('agent')
    expect(store.useStore.getState().prompt).toBe('')
    expect(store.useStore.getState().agentInputDrafts).toEqual({})
    store.useStore.getState().setAppMode('gallery')
    expect(store.useStore.getState().prompt).toBe('Gallery only')
  })

  it('does not display the Gallery draft when Agent draft persistence is disabled', async () => {
    store.useStore.getState().setSettings({ agentPersistInputOnRestart: false })
    await reloadPersistedState()
    expect(store.useStore.getState().prompt).toBe('')
    expect(store.useStore.getState().agentInputDrafts).toEqual({})
    expect(store.useStore.getState().galleryInputDraft?.prompt).toBe('Gallery only')
  })

  it('still migrates legacy Agent root input without a Gallery draft field', async () => {
    const saved = JSON.parse(storage.getItem('gpt-image-playground')!)
    delete saved.state.galleryInputDraft
    saved.state.prompt = 'Legacy Agent draft'
    storage.setItem('gpt-image-playground', JSON.stringify(saved))
    await reloadPersistedState()
    store.useStore.getState().setAppMode('agent')
    expect(store.useStore.getState().prompt).toBe('Legacy Agent draft')
    expect(store.useStore.getState().agentInputDrafts.conversation.prompt).toBe('Legacy Agent draft')
  })
})
