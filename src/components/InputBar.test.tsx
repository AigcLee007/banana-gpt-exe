import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { DEFAULT_PARAMS } from '../types'
import { createDefaultOpenAIProfile, DEFAULT_SETTINGS, normalizeSettings } from '../lib/apiProfiles'
import { BANANA_GALLERY_MODELS, usesGeminiImageParams } from '../lib/bananaModels'
import { calculateImageSize } from '../lib/size'

const draft = vi.hoisted(() => ({ state: {} as Record<string, unknown>, pickerOnChange: null as ((model: string) => void) | null }))
vi.mock('./ImageModelPicker', async (importOriginal) => {
  const original = await importOriginal<typeof import('./ImageModelPicker')>()
  return { default: (props: Parameters<typeof original.default>[0]) => {
    if (props.memoryScope === 'gallery') draft.pickerOnChange = props.onChange
    return <original.default {...props} />
  } }
})
vi.mock('../store', () => ({
  useStore: Object.assign((selector: (state: Record<string, unknown>) => unknown) => selector(draft.state), { getState: () => draft.state }),
  submitTask: vi.fn(), submitAgentMessage: vi.fn(), stopAgentResponse: vi.fn(), addImageFromFile: vi.fn(),
  createInputImageFromFile: vi.fn(), deleteImageIfUnreferenced: vi.fn(), updateTaskInStore: vi.fn(),
  removeMultipleTasks: vi.fn(), getCachedImage: vi.fn(), ensureImageCached: vi.fn(), getActiveAgentRounds: vi.fn(),
}))
import InputBar from './InputBar'

beforeEach(() => {
  draft.pickerOnChange = null
  vi.stubGlobal('window', { innerWidth: 1280 })
  draft.state = {
    prompt: '', appMode: 'gallery', inputImages: [], params: { ...DEFAULT_PARAMS }, settings: DEFAULT_SETTINGS,
    selectedTaskIds: [], tasks: [], agentConversations: [], searchQuery: '', filterStatus: 'all', filterFavorite: false,
  }
})
afterEach(() => vi.unstubAllGlobals())

describe('image composer parameter controls', () => {
  it.each(['gallery', 'agent'])('groups the compact compression and clear actions in %s', mode => {
    draft.state.appMode = mode
    expect(renderToStaticMarkup(<InputBar />)).not.toContain('aria-label="压缩参考图"')
    draft.state.inputImages = [{ id: 'reference', dataUrl: 'data:image/png;base64,YQ==' }]
    const actions = renderToStaticMarkup(<InputBar />).match(/<div[^>]*aria-label="参考图操作"[^>]*>([\s\S]*?)<\/div>/)?.[1]
    expect(actions).toMatch(/aria-label="压缩参考图".*>压缩<\/span>.*>清空<\/span>/)
    draft.state.maskDraft = { targetImageId: 'reference' }
    expect(renderToStaticMarkup(<InputBar />)).not.toContain('aria-label="压缩参考图"')
  })
  it.each([
    ['gallery', '1K'], ['gallery', '4K'], ['agent', '2K'], ['agent', '4K'],
  ] as const)('shows the fixed Sunburst stable price in %s at %s', (mode, tier) => {
    const model = 'gpt-image-2.6-sunburst-better'
    const profile = createDefaultOpenAIProfile({ model })
    draft.state.appMode = mode
    draft.state.params = { ...DEFAULT_PARAMS, size: calculateImageSize(tier, '16:9')!, geminiImageSize: '2K' }
    draft.state.settings = normalizeSettings({ ...DEFAULT_SETTINGS, profiles: [profile], activeProfileId: profile.id, agentImageModel: model })

    const html = renderToStaticMarkup(<InputBar />)
    expect(html).toContain('GPT-Image-2.6 Sunburst · 稳定优质 · 3.75 💎')
    expect(html).toContain(`3.75 💎/图 · 当前 ${tier}`)
  })

  it.each(['gallery', 'agent'])('shows the dedicated 4K price and matching dimensions in %s', (mode) => {
    const model = 'gpt-image-2.6-sunburst-better-4K'
    const profile = createDefaultOpenAIProfile({ model })
    draft.state.appMode = mode
    draft.state.params = { ...DEFAULT_PARAMS, size: '1024x768' }
    draft.state.settings = normalizeSettings({ ...DEFAULT_SETTINGS, profiles: [profile], activeProfileId: profile.id, agentImageModel: model })

    const html = renderToStaticMarkup(<InputBar />)
    expect(html).toContain('GPT-Image-2.6 Sunburst · 4K专线 · 5.0 💎')
    expect(html).toContain(`>${calculateImageSize('4K', '4:3')}</button>`)
  })

  it.each(['gallery', 'agent'])('shows dedicated Midjourney controls in %s mode', (mode) => {
    const profile = createDefaultOpenAIProfile({ model: 'Midjourney v8.2-Low' })
    draft.state.appMode = mode
    draft.state.params = { ...DEFAULT_PARAMS, size: '1:1', midjourneyQuality: '0.25' }
    draft.state.settings = normalizeSettings({ ...DEFAULT_SETTINGS, profiles: [profile], activeProfileId: profile.id, agentImageModel: 'Midjourney v8.2-High' })
    const html = renderToStaticMarkup(<InputBar />)
    for (const label of ['比例', '版本', '生成组数/次数']) expect(html).toContain('>' + label + '</span>')
    expect(html).toContain('Midjourney 8.2')
    expect(html).not.toContain('0.25')
    for (const label of ['尺寸', '透明背景', '格式', '复杂度', '质量', '高清']) expect(html).not.toContain('>' + label + '</span>')
  })
  it.each(['gallery','agent'])('shows the Fast line price and fixed version in %s', mode => {
    const model='Midjourney-v8.2-Fast'
    const profile=createDefaultOpenAIProfile({model})
    draft.state.appMode=mode
    draft.state.params={...DEFAULT_PARAMS,size:'1:1',midjourneyNijiVersion:'7'}
    draft.state.settings=normalizeSettings({...DEFAULT_SETTINGS,profiles:[profile],activeProfileId:profile.id,agentImageModel:model})
    const html=renderToStaticMarkup(<InputBar />)
    expect(html).toContain('官转特价')
    expect(html).toContain('2 💎/图，8 💎/组')
    const version=html.match(/<label[^>]*data-param="midjourney-version"[^>]*>([\s\S]*?)<\/label>/)?.[1]
    expect(version).toContain('该线路固定 Midjourney 8.2')
    expect(version).toContain('Midjourney 8.2')
    expect(version).not.toContain('Niji')
  })
  it.each(['gallery', 'agent'])('shows Seedream 5.5 controls and picker price without extra notes in %s', mode => {
    draft.state.prompt = 'cup'
    const model = 'seedream-v5.5'
    const profile = createDefaultOpenAIProfile({ model })
    draft.state.appMode = mode
    draft.state.params = { ...DEFAULT_PARAMS, size: '1.5K', n: 3 }
    draft.state.inputImages = [{ id: 'one', dataUrl: 'data:image/png;base64,YQ==' }, { id: 'two', dataUrl: 'data:image/png;base64,Yg==' }]
    draft.state.settings = normalizeSettings({ ...DEFAULT_SETTINGS, profiles: [profile], activeProfileId: profile.id, agentImageModel: model })
    const html = renderToStaticMarkup(<InputBar />)
    expect(html).toContain('Seedream 5.5')
    expect(html).toContain('>比例</span>')
    expect(html).toContain('>清晰度</span>')
    expect(html).toContain('>1.5K</span>')
    expect(html).toContain('最多 10 张参考图')
    expect(html).toContain('官转')
    expect(html).toContain(' · 5 💎/图 · 参考图 0.6 💎/张 · 当前 1.5K')
    expect(html).not.toContain('role="note"')
    for (const label of ['质量', '透明背景', '格式', '复杂度']) expect(html).not.toContain('>' + label + '</span>')
  })
  it.each(['gallery','agent'])('uses actual Seedream official resolution prices in %s', mode => {
    const model='seedream-v5.5'
    const profile=createDefaultOpenAIProfile({model})
    draft.state.appMode=mode
    draft.state.settings=normalizeSettings({...DEFAULT_SETTINGS,profiles:[profile],activeProfileId:profile.id,agentImageModel:model})
    for(const [size,price] of [['1K',4.5],['1.5K',5],['2K',6.2]] as const){
      draft.state.params={...DEFAULT_PARAMS,size}
      const html=renderToStaticMarkup(<InputBar />)
      expect(html).toContain(` · ${price} 💎/图 · 参考图 0.6 💎/张 · 当前 ${size}`)
      expect(html).not.toContain('各尺寸同价')
      expect(html).not.toContain('role="note"')
    }
  })
  it.each(['gallery', 'agent'])('restores portrait ratio and resolution from saved Seedream dimensions in %s', mode => {
    const model = 'seedream-v5.5'
    const profile = createDefaultOpenAIProfile({ model })
    draft.state.appMode = mode
    draft.state.params = { ...DEFAULT_PARAMS, size: '1152x2048' }
    draft.state.settings = normalizeSettings({ ...DEFAULT_SETTINGS, profiles: [profile], activeProfileId: profile.id, agentImageModel: model })
    const html = renderToStaticMarkup(<InputBar />)
    expect(html).toContain('>9:16</span>')
    expect(html).toContain('>1.5K</span>')
  })
  it.each(['gallery', 'agent'])('shows Visionary-specific price and limits in %s without standard line estimates', mode => {
    const model = 'seedream-5.5'
    const profile = createDefaultOpenAIProfile({ model })
    draft.state.appMode = mode
    draft.state.params = { ...DEFAULT_PARAMS, size: '9:16', seedreamResolution: '1K', n: 3 }
    draft.state.settings = normalizeSettings({ ...DEFAULT_SETTINGS, profiles: [profile], activeProfileId: profile.id, agentImageModel: model })
    const html = renderToStaticMarkup(<InputBar />)
    for (const label of ['比例', '清晰度']) expect(html).toContain('>' + label + '</span>')
    for (const text of ['特价', '3.75 💎/图', '最多 9 张参考图']) expect(html).toContain(text)
    expect(html).not.toContain('role="note"')
    for (const text of ['价格待配置', '4.5 💎', '0.6 💎', 'Visionary 线路']) expect(html).not.toContain(text)
    for (const label of ['质量', '透明背景', '格式', '复杂度']) expect(html).not.toContain('>' + label + '</span>')
  })
  it('normalizes a standard 1.5K landscape selection when switching to Visionary', () => {
    const profile = createDefaultOpenAIProfile({ model: 'seedream-v5.5' })
    draft.state.settings = normalizeSettings({ ...DEFAULT_SETTINGS, profiles: [profile], activeProfileId: profile.id })
    draft.state.params = { ...DEFAULT_PARAMS, size: '2048x1152' }
    draft.state.setSettings = vi.fn()
    const setParams = vi.fn()
    draft.state.setParams = setParams
    renderToStaticMarkup(<InputBar />)
    draft.pickerOnChange!('seedream-5.5')
    expect(draft.state.setSettings).toHaveBeenCalledWith({ model: 'seedream-5.5', apiMode: 'images' })
    expect(setParams).toHaveBeenCalledWith(expect.objectContaining({ size: '16:9', seedreamResolution: '2K' }))
  })
  it.each(BANANA_GALLERY_MODELS.filter(item => !usesGeminiImageParams(item.model) && item.providerRoute !== 'midjourney' && item.providerRoute !== 'seedream-images' && item.providerRoute !== 'seedream-visionary-images').flatMap(item =>
    ['gallery', 'agent'].map(mode => [mode, item.model]),
  ))('exposes output options only on 1K animation lines for %s using %s', (mode, model) => {
    const profile = createDefaultOpenAIProfile({ model: mode === 'gallery' ? model : 'gemini-3-pro-image-preview' })
    draft.state.appMode = mode
    draft.state.settings = normalizeSettings({ ...DEFAULT_SETTINGS, profiles: [profile], activeProfileId: profile.id, agentImageModel: model })
    const html = renderToStaticMarkup(<InputBar />)
    for (const label of ['压缩率', '审核']) expect(html).not.toContain('>' + label + '</span>')
    if (model.endsWith('-1k')) {
      expect(html).toContain('>格式</span>')
      expect(html).toContain('>复杂度</span>')
    } else {
      expect(html).not.toContain('>格式</span>')
      expect(html).not.toContain('>复杂度</span>')
    }
    expect(html).toContain('>尺寸</span>')
    expect(html).toContain('>质量</span>')
    expect(html).toContain('>数量</span>')
    expect(html).not.toContain('placeholder="0-100"')
    if (mode === 'gallery') {
      expect(html).toContain('>透明背景</span>')
      expect(html).toContain('grid-cols-[minmax(0,1fr)_6.5rem_5.5rem_4.75rem_4rem]')
    } else {
      expect(html).not.toContain('>透明背景</span>')
      expect(html).toContain('grid-cols-[minmax(0,1fr)_6.5rem_5.5rem_4rem]')
    }
  })

  it('shows GIF frame bounds and defaults for GPT Image 2.6', () => {
    const profile = createDefaultOpenAIProfile({ model: 'gpt-image-2.6-sunburst-1k' })
    draft.state.settings = normalizeSettings({ ...DEFAULT_SETTINGS, profiles: [profile], activeProfileId: profile.id })
    draft.state.params = { ...DEFAULT_PARAMS, output_format: 'gif' }
    const html = renderToStaticMarkup(<InputBar />)
    expect(html).toContain('>复杂度</span>')
    expect(html).toContain('aria-label="GIF 帧数"')
    expect(html).toContain('min="2" max="16"')
    expect(html).toContain('value="9"')
    expect(html).toContain('aria-label="GIF 每帧时长（毫秒）"')
    expect(html).toContain('min="20" max="2000"')
    expect(html).toContain('value="200"')
  })

  it('keeps SVG and GIF disabled in Agent mode', () => {
    draft.state.appMode = 'agent'
    draft.state.settings = normalizeSettings({ ...DEFAULT_SETTINGS, agentImageModel: 'gpt-image-2.6-sunburst-1k' })
    const html = renderToStaticMarkup(<InputBar />)
    expect(html).toMatch(/<option value="svg" disabled=""/)
    expect(html).toMatch(/<option value="gif" disabled=""/)
  })

  it('disables SVG with reference images while leaving GIF available', () => {
    const profile = createDefaultOpenAIProfile({ model: 'gpt-image-2.6-flare-1k' })
    draft.state.settings = normalizeSettings({ ...DEFAULT_SETTINGS, profiles: [profile], activeProfileId: profile.id })
    draft.state.inputImages = [{ id: 'ref', dataUrl: 'data:image/png;base64,AAAA' }]
    const html = renderToStaticMarkup(<InputBar />)
    expect(html).toMatch(/<option value="svg" disabled=""/)
    expect(html).not.toMatch(/<option value="gif" disabled=""/)
  })

  it.each([
    { provider: 'openai', model: 'gpt-6.1-sol', apiMode: 'responses' as const, imageGenerationModel: 'gpt-image-2.6-sunburst-1k' },
  ])('exposes advanced output controls for $provider $apiMode profiles', (overrides) => {
    const profile = createDefaultOpenAIProfile(overrides)
    draft.state.settings = normalizeSettings({ ...DEFAULT_SETTINGS, profiles: [profile], activeProfileId: profile.id })
    const html = renderToStaticMarkup(<InputBar />)
    expect(html).toContain('aria-label="输出格式"')
    expect(html).toContain('>复杂度</span>')
    expect(html).not.toMatch(/<option value="gif" disabled=""/)
  })

  it('switches a Responses profile to the Gemini route when selecting Nano Banana', () => {
    const profile = createDefaultOpenAIProfile({ apiMode: 'responses', model: 'gpt-6.1-sol', imageGenerationModel: 'gpt-image-2.6-sunburst' })
    draft.state.settings = normalizeSettings({ ...DEFAULT_SETTINGS, profiles: [profile], activeProfileId: profile.id })
    const setSettings = vi.fn()
    draft.state.setSettings = setSettings
    draft.state.setParams = vi.fn()
    renderToStaticMarkup(<InputBar />)
    draft.pickerOnChange!('gemini-3-pro-image-preview')
    expect(setSettings).toHaveBeenCalledWith({ model: 'gemini-3-pro-image-preview', apiMode: 'images' })
  })

  it('updates the Responses image tool model while preserving the text model', () => {
    const profile = createDefaultOpenAIProfile({ apiMode: 'responses', model: 'gpt-6.1-sol', imageGenerationModel: 'gpt-image-2.6-sunburst' })
    draft.state.settings = normalizeSettings({ ...DEFAULT_SETTINGS, profiles: [profile], activeProfileId: profile.id })
    const setSettings = vi.fn()
    draft.state.setSettings = setSettings
    draft.state.setParams = vi.fn()
    renderToStaticMarkup(<InputBar />)
    draft.pickerOnChange!('gpt-image-2.6-sunburst-better')
    expect(setSettings).toHaveBeenCalledWith({ profiles: [expect.objectContaining({ apiMode: 'responses', model: 'gpt-6.1-sol', imageGenerationModel: 'gpt-image-2.6-sunburst-better' })] })
  })

  it.each(BANANA_GALLERY_MODELS.filter(item => usesGeminiImageParams(item.model)).map(item => [item.model]))(
    'preserves the Nano Banana aspect ratio and size controls for %s', (model) => {
      const profile = createDefaultOpenAIProfile({ model })
      draft.state.settings = normalizeSettings({ ...DEFAULT_SETTINGS, profiles: [profile], activeProfileId: profile.id })
      const html = renderToStaticMarkup(<InputBar />)
      expect(html).toContain('>比例</span>')
      expect(html).toContain('>图片尺寸</span>')
      expect(html).toContain('grid-cols-[minmax(0,1fr)_6.5rem_10rem_4rem]')
    },
  )
})
