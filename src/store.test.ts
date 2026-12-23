import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { DEFAULT_PARAMS } from './types'
import { createDefaultFalProfile, createDefaultOpenAIProfile, DEFAULT_RESPONSES_MODEL, DEFAULT_SETTINGS, normalizeSettings } from './lib/apiProfiles'
import type { AgentConversation, ExportData, StoredImage, StoredImageThumbnail, TaskRecord } from './types'
import { getSelectedImageMentionLabel } from './lib/promptImageMentions'
vi.mock('./lib/db', () => {
  const tasks = new Map<string, TaskRecord>()
  const images = new Map<string, StoredImage>()
  const thumbnails = new Map<string, StoredImageThumbnail>()
  const agentConversations = new Map<string, AgentConversation>()
  let imageSeq = 0

  return {
    CURRENT_THUMBNAIL_VERSION: 2,
    getAllTasks: async () => [...tasks.values()],
    putTask: async (task: TaskRecord) => {
      tasks.set(task.id, task)
      return task.id
    },
    deleteTask: async (id: string) => {
      tasks.delete(id)
    },
    clearTasks: async () => {
      tasks.clear()
    },
    getAllAgentConversations: async () => [...agentConversations.values()],
    putAgentConversation: async (conversation: AgentConversation) => {
      agentConversations.set(conversation.id, conversation)
      return conversation.id
    },
    deleteAgentConversation: async (id: string) => {
      agentConversations.delete(id)
    },
    clearAgentConversations: async () => {
      agentConversations.clear()
    },
    replaceAgentConversations: async (conversations: AgentConversation[]) => {
      agentConversations.clear()
      for (const conversation of conversations) agentConversations.set(conversation.id, conversation)
    },
    getImage: async (id: string) => images.get(id),
    getImageThumbnail: async (id: string) => thumbnails.get(id),
    getStoredFreshImageThumbnail: async (id: string) => thumbnails.get(id),
    getAllImageIds: async () => [...images.keys()],
    getAllImages: async () => [...images.values()],
    getAllColorEditRecords: async () => [],
    putImage: async (image: StoredImage) => {
      images.set(image.id, image)
      return image.id
    },
    putImageThumbnail: async (thumbnail: StoredImageThumbnail) => {
      thumbnails.set(thumbnail.id, thumbnail)
      return thumbnail.id
    },
    deleteImage: async (id: string) => {
      images.delete(id)
      thumbnails.delete(id)
    },
    clearImages: async () => {
      images.clear()
      thumbnails.clear()
    },
    storeImage: async (dataUrl: string, source: StoredImage['source'] = 'upload') => {
      const id = `stored-image-${++imageSeq}`
      images.set(id, { id, dataUrl, source, createdAt: Date.now() })
      return id
    },
  }
})
vi.mock('./lib/api', () => ({
  callImageApi: vi.fn(async () => ({
    images: [],
    actualParams: {},
    actualParamsList: [],
    revisedPrompts: [],
  })),
}))
vi.mock('./lib/videoAssetBridge', () => ({ ensureGalleryImageAssets: vi.fn(async () => []) }))
vi.mock('./lib/upscaleApi', async (original) => ({
  ...await original<typeof import('./lib/upscaleApi')>(),
  upscaleImage: vi.fn(() => new Promise(() => {})),
}))
vi.mock('./lib/canvasImage', async (original) => ({
  ...await original<typeof import('./lib/canvasImage')>(),
  getImageDimensions: vi.fn(async () => ({ width: 3840, height: 2160 })),
  toApiInputImageDataUrl: vi.fn(async (dataUrl: string) => dataUrl),
}))
vi.mock('./lib/agentApi', () => ({
  callAgentConversationTitleApi: vi.fn(async () => '标题'),
  callAgentResponsesApi: vi.fn(() => new Promise(() => {})),
  callBatchImageSingle: vi.fn(async (opts: { batchItemId: string; prompt: string }) => ({
    batchItemId: opts.batchItemId,
    image: { dataUrl: 'data:image/png;base64,batch-output', revisedPrompt: opts.prompt },
    error: null,
  })),
  parseBatchImageCallArguments: vi.fn((args: string) => {
    try {
      const parsed = JSON.parse(args) as { images?: Array<{ id?: string; prompt?: string }> }
      return parsed.images?.map((item, index) => ({
        id: item.id || `image_${index + 1}`,
        prompt: item.prompt || '',
      })) ?? null
    } catch {
      return null
    }
  }),
}))
import { clearAgentConversations, clearImages, getAllAgentConversations, getAllTasks, getImage, putAgentConversation, putImage, putImageThumbnail, putTask as putDbTask } from './lib/db'
import { callAgentResponsesApi, callBatchImageSingle } from './lib/agentApi'
import { callImageApi } from './lib/api'
import { upscaleImage } from './lib/upscaleApi'
import { getImageDimensions, toApiInputImageDataUrl } from './lib/canvasImage'
import { getGeminiOutputPixels } from './lib/geminiImageSizing'
import { AGENT_FIXED_MODEL } from './lib/bananaModels'
import { cleanStaleAgentInputDrafts, clearFailedTasks, deleteAgentRoundFromConversation, editOutputs, ensureImageThumbnailCached, exportData, getActiveAgentRounds, getErrorToastMessage, getPersistedState, getTaskApiProfile, importData, initStore, markInterruptedOpenAIRunningTasks, markInterruptedUpscaleTasks, migratePersistedState, retryTask, submitUpscaleTask, regenerateAgentAssistantMessage, remapAgentRoundMentionsForPathChange, removeTask, reuseConfig, submitAgentMessage, submitTask, useStore } from './store'

const imageA = { id: 'image-a', dataUrl: 'data:image/png;base64,a' }
const imageB = { id: 'image-b', dataUrl: 'data:image/png;base64,b' }

describe('classic Agent workbench image tools', () => {
  const tool = { accountId: 'session-image-only', model: 'gemini-3-pro-image-preview' }
  beforeEach(() => {
    vi.stubGlobal('window', { workbench: { agentAccount: vi.fn(), imageAccount: async () => tool } })
    const profile = createDefaultOpenAIProfile({ id: 'legacy', apiKey: 'legacy-test-only', baseUrl: 'https://vip.aittco.com/v1' })
    useStore.setState({ settings: normalizeSettings({ ...DEFAULT_SETTINGS, profiles: [profile], activeProfileId: profile.id,
      agentImageModel: tool.model }), appMode: 'agent', tasks: [], agentConversations: [], activeAgentConversationId: null,
      agentEditingRoundId: null, prompt: 'cup', inputImages: [], maskDraft: null, params: DEFAULT_PARAMS, showToast: vi.fn() })
    vi.mocked(callImageApi).mockReset().mockResolvedValue({ images: ['data:image/png;base64,QQ=='] })
    vi.mocked(callAgentResponsesApi).mockReset()
  })
  afterEach(() => { vi.unstubAllGlobals() })
  it.each(['generate_image', 'generate_image_batch'])('isolates %s billing and prevents legacy replay', async name => {
    const item = { id: 'cup', prompt: 'cup' }
    vi.mocked(callAgentResponsesApi).mockResolvedValueOnce({ text: '', images: [], outputItems: [{
      type: 'function_call', name, call_id: 'img', arguments: JSON.stringify(name === 'generate_image' ? item : { images: [item] }),
    }] }).mockResolvedValueOnce({ text: 'done', images: [], outputItems: [] })
    await submitAgentMessage(undefined, tool)
    await vi.waitFor(() => expect(useStore.getState().agentConversations[0]?.rounds[0]?.status).toBe('done'))
    expect(vi.mocked(callAgentResponsesApi).mock.calls[0][0].profile.apiKey).toBe('legacy-test-only')
    const opts = vi.mocked(callImageApi).mock.calls[0][0]
    expect(opts).toMatchObject({ sourceMode: 'agent', nativeImage: { accountId: tool.accountId },
      settings: { apiKey: '', model: tool.model, customProviders: [], profiles: [{ apiKey: '', apiProxy: false }] } })
    expect(JSON.stringify(opts)).not.toContain('legacy-test-only')
    const { tasks, agentConversations } = useStore.getState()
    expect(tasks[0].workbenchImage).toBe(true)
    expect(JSON.stringify([tasks, agentConversations])).not.toContain(tool.accountId)
    await retryTask(tasks[0])
    await regenerateAgentAssistantMessage(agentConversations[0].id, agentConversations[0].rounds[0].id)
    useStore.setState({ prompt: 'more' })
    await submitAgentMessage()
    expect(callImageApi).toHaveBeenCalledTimes(1)
    expect(callAgentResponsesApi).toHaveBeenCalledTimes(2)
  })
  it('refuses stale image accounts and model changes before any request', async () => {
    await submitAgentMessage(undefined, { ...tool, accountId: 'previous' })
    await submitAgentMessage(undefined, { ...tool, model: 'other' })
    expect(callAgentResponsesApi).not.toHaveBeenCalled()
    expect(callImageApi).not.toHaveBeenCalled()
    expect(useStore.getState().prompt).toBe('cup')
  })
  it('ends the round on an uncertain workbench image result without asking the model to retry', async () => {
    vi.mocked(callAgentResponsesApi).mockResolvedValue({ text: '', images: [], outputItems: [{
      type: 'function_call', name: 'generate_image', call_id: 'uncertain', arguments: '{"id":"cup","prompt":"cup"}',
    }] })
    vi.mocked(callImageApi).mockRejectedValueOnce(Error('请核对本站记录'))
    await submitAgentMessage(undefined, tool)
    await vi.waitFor(() => expect(useStore.getState().agentConversations[0]?.rounds[0]?.status).toBe('error'))
    expect(callImageApi).toHaveBeenCalledTimes(1)
    expect(callAgentResponsesApi).toHaveBeenCalledTimes(1)
    expect(useStore.getState().tasks[0]).toMatchObject({ status: 'error', workbenchImage: true })
  })
})

describe('Seedream 5.5 image tasks', () => {
  beforeEach(async () => {
    const profile = createDefaultOpenAIProfile({ id: 'seedream55', apiKey: 'test-key', model: 'seedream-v5.5' })
    useStore.setState({ settings: normalizeSettings({ ...DEFAULT_SETTINGS, profiles: [profile], activeProfileId: profile.id, agentImageModel: 'seedream-v5.5' }), appMode: 'gallery', tasks: [], agentConversations: [], activeAgentConversationId: null, agentEditingRoundId: null, prompt: 'a cup', inputImages: [], maskDraft: null, params: { ...DEFAULT_PARAMS, size: '1.5K' }, reusedTaskApiProfileId: null, reusedTaskApiProfileMissing: false, showToast: vi.fn(), setConfirmDialog: vi.fn() })
    vi.mocked(callImageApi).mockReset().mockResolvedValue({ images: ['data:image/png;base64,seedream'] })
    vi.mocked(callAgentResponsesApi).mockReset()
  })
  afterEach(() => { vi.mocked(callImageApi).mockResolvedValue({ images: [] }) })

  it('persists the actual Visionary line and preserves it when reusing history or retrying after switching lines', async () => {
    useStore.getState().setSettings({ model: 'seedream-5.5', apiMode: 'images' })
    useStore.setState({ params: { ...DEFAULT_PARAMS, size: '9:16', seedreamResolution: '1K' } })
    await submitTask()
    await vi.waitFor(() => expect(useStore.getState().tasks[0]?.status).toBe('done'))
    const task = useStore.getState().tasks[0]
    expect((await getAllTasks()).find(saved => saved.id === task.id)).toMatchObject({ apiModel: 'seedream-5.5', params: { size: '9:16', seedreamResolution: '1K' } })
    useStore.getState().setSettings({ model: 'seedream-v5.5' })
    await retryTask(task)
    await vi.waitFor(() => expect(callImageApi).toHaveBeenCalledTimes(2))
    expect(vi.mocked(callImageApi).mock.calls[1][0]).toMatchObject({ settings: { model: 'seedream-5.5' }, params: { size: '9:16', seedreamResolution: '1K' } })
    await reuseConfig(task)
    expect(useStore.getState().settings.model).toBe('seedream-5.5')
    expect(useStore.getState().params).toMatchObject({ size: '9:16', seedreamResolution: '1K' })
  })
  it.each(['generate_image', 'generate_image_batch'])('persists Visionary Agent %s outputs with its separate resolution', async name => {
    useStore.setState(state => ({ appMode: 'agent', settings: normalizeSettings({ ...state.settings, agentImageModel: 'seedream-5.5' }), params: { ...DEFAULT_PARAMS, size: '16:9', seedreamResolution: '2K' } }))
    vi.mocked(callAgentResponsesApi).mockResolvedValueOnce({ text: '', images: [], outputItems: [{ type: 'function_call', name, call_id: 'visionary-tool', arguments: JSON.stringify(name === 'generate_image' ? { id: 'cup', prompt: 'cup' } : { images: [{ id: 'cup', prompt: 'cup' }] }) }] })
      .mockResolvedValueOnce({ text: 'done', images: [], outputItems: [] })
    await submitAgentMessage()
    await vi.waitFor(() => expect(useStore.getState().tasks[0]?.status).toBe('done'))
    expect(callImageApi).toHaveBeenCalledTimes(1)
    expect(vi.mocked(callImageApi).mock.calls[0][0]).toMatchObject({ settings: { model: 'seedream-5.5' }, params: { n: 1, size: '16:9', seedreamResolution: '2K' } })
    expect(useStore.getState().tasks[0]).toMatchObject({ apiModel: 'seedream-5.5', params: { seedreamResolution: '2K' } })
  })
  it('stops an Agent round after a Visionary timeout rather than automatically submitting again', async () => {
    const { Seedream55VisionaryTimeoutError } = await import('./lib/seedream55')
    useStore.setState(state => ({ appMode: 'agent', settings: normalizeSettings({ ...state.settings, agentImageModel: 'seedream-5.5' }) }))
    vi.mocked(callAgentResponsesApi).mockResolvedValue({ text: '', images: [], outputItems: [{ type: 'function_call', name: 'generate_image', call_id: 'timeout-tool', arguments: '{"id":"cup","prompt":"cup"}' }] })
    vi.mocked(callImageApi).mockRejectedValue(new Seedream55VisionaryTimeoutError())
    await submitAgentMessage()
    await vi.waitFor(() => expect(useStore.getState().agentConversations[0]?.rounds[0]?.status).toBe('error'))
    expect(callImageApi).toHaveBeenCalledTimes(1)
    expect(callAgentResponsesApi).toHaveBeenCalledTimes(1)
    expect(useStore.getState().tasks[0].error).toContain('New API')
  })
  it('keeps the original-task warning when the Gallery watchdog expires first', async () => {
    vi.useFakeTimers()
    useStore.getState().setSettings({ model: 'seedream-5.5', apiMode: 'images', timeout: 1 })
    useStore.setState({ params: { ...DEFAULT_PARAMS, size: '1:1', seedreamResolution: '2K' } })
    vi.mocked(callImageApi).mockImplementation(() => new Promise(() => {}))
    await submitTask()
    await vi.advanceTimersByTimeAsync(1100)
    expect(callImageApi).toHaveBeenCalledTimes(1)
    expect(useStore.getState().tasks[0]).toMatchObject({ status: 'error' })
    expect(useStore.getState().tasks[0].error).toMatch(/New API.*原任务/)
    vi.useRealTimers()
  })
  it('asks to check the original New API task after restarting an interrupted Visionary generation', () => {
    const task: TaskRecord = { id: 'interrupted-visionary', prompt: 'cup', params: { ...DEFAULT_PARAMS, size: '1:1', seedreamResolution: '2K' }, apiProvider: 'openai', apiModel: 'seedream-5.5', inputImageIds: [], outputImages: [], status: 'running', error: null, createdAt: 100, finishedAt: null, elapsed: null }
    const result = markInterruptedOpenAIRunningTasks([task, { ...task, id: 'standard', apiModel: 'seedream-v5.5' }], 200)
    expect(result.tasks[0]).toMatchObject({ status: 'error' })
    expect(result.tasks[0].error).toMatch(/New API.*原任务/)
    expect(result.tasks[1].error).toBe('请求中断')
    expect(callImageApi).not.toHaveBeenCalled()
  })
  it('regenerates a historical Visionary Agent reply with its original line and resolution', async () => {
    useStore.setState(state => ({ appMode: 'agent', settings: normalizeSettings({ ...state.settings, agentImageModel: 'seedream-5.5' }), params: { ...DEFAULT_PARAMS, size: '9:16', seedreamResolution: '1K' } }))
    let calls = 0
    vi.mocked(callAgentResponsesApi).mockImplementation(async () => ++calls % 2
      ? { text: '', images: [], outputItems: [{ type: 'function_call', name: 'generate_image', call_id: `visionary-${calls}`, arguments: '{"id":"cup","prompt":"cup"}' }] }
      : { text: 'done', images: [], outputItems: [] })
    await submitAgentMessage()
    await vi.waitFor(() => expect(useStore.getState().agentConversations[0]?.rounds[0]?.status).toBe('done'))
    const conversation = useStore.getState().agentConversations[0]
    useStore.setState(state => ({ settings: normalizeSettings({ ...state.settings, agentImageModel: 'seedream-v5.5' }), params: { ...DEFAULT_PARAMS, size: '2K' } }))
    await regenerateAgentAssistantMessage(conversation.id, conversation.rounds[0].id)
    await vi.waitFor(() => expect(callImageApi).toHaveBeenCalledTimes(2))
    expect(vi.mocked(callImageApi).mock.calls[1][0]).toMatchObject({ settings: { model: 'seedream-5.5' }, params: { size: '9:16', seedreamResolution: '1K' } })
  })

  it('persists one task per output, model and size for history reuse', async () => {
    useStore.setState({ params: { ...DEFAULT_PARAMS, size: '2048x1152', n: 2 } })
    await submitTask()
    await vi.waitFor(() => expect(useStore.getState().tasks.every(task => task.status === 'done')).toBe(true))
    expect(useStore.getState().tasks).toHaveLength(2)
    expect(callImageApi).toHaveBeenCalledTimes(2)
    for (const [opts] of vi.mocked(callImageApi).mock.calls) expect(opts).toMatchObject({ settings: { model: 'seedream-v5.5', apiMode: 'images' }, params: { size: '2048x1152', n: 1 } })
    const task = useStore.getState().tasks[0]
    expect((await getAllTasks()).find(saved => saved.id === task.id)).toMatchObject({ apiModel: 'seedream-v5.5', params: { size: '2048x1152', n: 1 } })
    await reuseConfig(task)
    expect(useStore.getState().params.size).toBe('2048x1152')
    await retryTask(task)
    await vi.waitFor(() => expect(callImageApi).toHaveBeenCalledTimes(3))
    expect(vi.mocked(callImageApi).mock.calls[2][0].params.size).toBe('2048x1152')
  })
  it.each(['generate_image', 'generate_image_batch'])('routes Agent %s through the selected image model', async name => {
    useStore.setState({ appMode: 'agent' })
    vi.mocked(callAgentResponsesApi).mockResolvedValueOnce({ text: '', images: [], outputItems: [{ type: 'function_call', name, call_id: 'seedream-tool', arguments: JSON.stringify(name === 'generate_image' ? { id: 'cup', prompt: 'cup' } : { images: [{ id: 'cup', prompt: 'cup' }] }) }] })
      .mockResolvedValueOnce({ text: 'done', images: [], outputItems: [] })
    await submitAgentMessage()
    await vi.waitFor(() => expect(useStore.getState().tasks[0]?.status).toBe('done'))
    expect(callImageApi).toHaveBeenCalledTimes(1)
    expect(vi.mocked(callImageApi).mock.calls[0][0]).toMatchObject({ settings: { model: 'seedream-v5.5', apiMode: 'images' }, params: { n: 1, size: '1.5K' } })
    expect(useStore.getState().tasks[0]).toMatchObject({ apiModel: 'seedream-v5.5', params: { size: '1.5K' } })
  })
})

describe('Midjourney durable image tasks', () => {
  beforeEach(async () => {
    const profile = createDefaultOpenAIProfile({ id: 'mj-profile', apiKey: 'key', model: 'Midjourney v8.2-Low' })
    useStore.setState({ settings: normalizeSettings({ ...DEFAULT_SETTINGS, profiles: [profile], activeProfileId: profile.id, agentImageModel: 'Midjourney v8.2-High' }), appMode: 'gallery', tasks: [], agentConversations: [], activeAgentConversationId: null, agentEditingRoundId: null, prompt: 'a cup', inputImages: [], maskDraft: null, params: { ...DEFAULT_PARAMS, size: '16:9', midjourneyHd: true, midjourneyQuality: '2' }, reusedTaskApiProfileId: null, reusedTaskApiProfileMissing: false, showToast: vi.fn(), setConfirmDialog: vi.fn() })
    vi.mocked(callImageApi).mockReset()
    vi.mocked(callAgentResponsesApi).mockReset()
  })
  afterEach(() => { vi.useRealTimers(); vi.mocked(callImageApi).mockResolvedValue({ images: [] }) })

  it('persists the Fast Agent line and regenerates it after switching the current line', async () => {
    const fast = 'Midjourney-v8.2-Fast'
    const profile = createDefaultOpenAIProfile({id:'mj-profile',apiKey:'mock-key',model:fast})
    useStore.setState({appMode:'agent',settings:normalizeSettings({...DEFAULT_SETTINGS,profiles:[profile],activeProfileId:profile.id,agentImageModel:fast})})
    for(let i=0;i<2;i++) vi.mocked(callAgentResponsesApi)
      .mockResolvedValueOnce({text:'',images:[],outputItems:[{type:'function_call',name:'generate_image',call_id:`fast-${i}`,arguments:JSON.stringify({id:'cup',prompt:'cup'})}]})
      .mockResolvedValueOnce({text:'done',images:[],outputItems:[]})
    let sequence=0
    vi.mocked(callImageApi).mockImplementation(async opts=>{
      await opts.onMidjourneyTaskEnqueued?.({taskId:`fast-public-${++sequence}`})
      return {images:Array.from({length:4},(_,i)=>`data:image/png;base64,fast${i}`)}
    })
    await submitAgentMessage()
    await vi.waitFor(()=>expect(useStore.getState().tasks[0]?.status).toBe('done'))
    const conversation=useStore.getState().agentConversations[0]
    expect(conversation.rounds[0].midjourneyModel).toBe(fast)
    expect(useStore.getState().tasks[0]).toMatchObject({apiModel:fast,midjourney:{taskId:'fast-public-1',version:'8.2'}})
    useStore.setState(state=>({settings:{...state.settings,agentImageModel:'Midjourney-全系列'},params:{...state.params,midjourneyVersion:'6.1'}}))
    await regenerateAgentAssistantMessage(conversation.id,conversation.rounds[0].id)
    await vi.waitFor(()=>expect(callImageApi).toHaveBeenCalledTimes(2))
    expect(vi.mocked(callImageApi).mock.calls[1][0]).toMatchObject({settings:{model:fast},params:{midjourneyVersion:'8.2'}})
  })

  it('resumes a Fast gallery task through the stored model after the profile changes lines', async () => {
    const task:TaskRecord={id:'fast-resume',prompt:'cup',params:{...DEFAULT_PARAMS,size:'1:1',midjourneyVersion:'8.2'},apiProvider:'openai',apiProfileId:'mj-profile',apiModel:'Midjourney-v8.2-Fast',midjourney:{taskId:'saved-fast',phase:'polling',recoverable:true,version:'8.2'},inputImageIds:['missing-original'],outputImages:[],status:'running',error:null,createdAt:Date.now(),finishedAt:null,elapsed:null}
    useStore.setState({tasks:[task]})
    vi.mocked(callImageApi).mockResolvedValueOnce({images:Array.from({length:4},(_,i)=>`data:image/png;base64,resumedfast${i}`)})
    await retryTask(task)
    await vi.waitFor(()=>expect(useStore.getState().tasks[0].status).toBe('done'))
    expect(callImageApi).toHaveBeenCalledOnce()
    expect(vi.mocked(callImageApi).mock.calls[0][0]).toMatchObject({settings:{model:'Midjourney-v8.2-Fast'},resumeMidjourneyTaskId:'saved-fast'})
    expect(useStore.getState().tasks[0].outputImages).toHaveLength(4)
  })

  it('persists task ID before polling, submits once and stores all five outputs', async () => {
    vi.mocked(callImageApi).mockImplementationOnce(async (opts) => {
      await opts.onMidjourneySubmitting?.()
      await opts.onMidjourneyTaskEnqueued?.({ taskId: 'task-five' })
      const persisted = (await getAllTasks()).find(task => task.midjourney?.taskId === 'task-five')
      expect(persisted).toMatchObject({ apiModel: 'Midjourney-全系列', params: { n: 1, size: '16:9', midjourneyVersion: '8.2' }, midjourney: { version: '8.2' } })
      return { images: Array.from({ length: 5 }, (_, i) => `data:image/png;base64,image${i}`) }
    })
    await submitTask()
    await vi.waitFor(() => expect(useStore.getState().tasks[0].status).toBe('done'))
    expect(callImageApi).toHaveBeenCalledTimes(1)
    expect(useStore.getState().tasks[0].outputImages).toHaveLength(5)
    expect(useStore.getState().tasks[0].actualParams?.n).toBe(1)
  })

  it('treats the gallery count as explicit task groups, never four implicit requests', async () => {
    useStore.setState(state => ({ params: { ...state.params, n: 2 } }))
    vi.mocked(callImageApi).mockResolvedValue({ images: ['data:image/png;base64,a', 'data:image/png;base64,b'] })
    await submitTask()
    await vi.waitFor(() => expect(useStore.getState().tasks.every(task => task.status === 'done')).toBe(true))
    expect(callImageApi).toHaveBeenCalledTimes(2)
    expect(useStore.getState().tasks).toHaveLength(2)
    expect(vi.mocked(callImageApi).mock.calls.every(([opts]) => opts.params.n === 1)).toBe(true)
  })

  it('keeps submitted tasks running after restart and resumes GET through the existing ID', async () => {
    const task: TaskRecord = { id: 'mj-resume', prompt: 'a cup', params: { ...DEFAULT_PARAMS, size: '16:9' }, apiProvider: 'openai', apiProfileId: 'mj-profile', apiModel: 'Midjourney v8.2-High', midjourney: { taskId: 'task-resume', phase: 'polling', recoverable: true }, inputImageIds: [], outputImages: [], status: 'running', error: null, createdAt: Date.now(), finishedAt: null, elapsed: null }
    expect(markInterruptedOpenAIRunningTasks([task]).interruptedTasks).toHaveLength(0)
    useStore.setState({ tasks: [task] })
    vi.mocked(callImageApi).mockResolvedValueOnce({ images: ['data:image/png;base64,resumed'] })
    await retryTask(task)
    await vi.waitFor(() => expect(useStore.getState().tasks.find(item => item.id === task.id)?.status).toBe('done'))
    expect(useStore.getState().tasks).toHaveLength(1)
    expect(vi.mocked(callImageApi).mock.calls[0][0]).toMatchObject({ resumeMidjourneyTaskId: 'task-resume', settings: { model: 'Midjourney-全系列' }, params: { midjourneyVersion: '8.2' } })
  })

  it('recovers a persisted Niji task without requiring local reference files or making a new task group', async () => {
    const task: TaskRecord = { id: 'mj-niji-resume', prompt: 'cup', params: { ...DEFAULT_PARAMS, size: '16:9', midjourneyNijiVersion: '7' }, apiProvider: 'openai', apiProfileId: 'mj-profile', apiModel: 'Midjourney-全系列', midjourney: { taskId: 'existing-public', nijiVersion: '7', phase: 'polling', recoverable: true }, inputImageIds: ['missing-original'], outputImages: [], status: 'running', error: null, createdAt: Date.now(), finishedAt: null, elapsed: null }
    useStore.setState({ tasks: [task] })
    vi.mocked(callImageApi).mockResolvedValueOnce({ images: Array.from({ length: 4 }, (_, i) => `data:image/png;base64,niji-resume${i}`) })
    await retryTask(task)
    await vi.waitFor(() => expect(useStore.getState().tasks[0].status).toBe('done'))
    expect(callImageApi).toHaveBeenCalledOnce()
    expect(vi.mocked(callImageApi).mock.calls[0][0]).toMatchObject({ resumeMidjourneyTaskId: 'existing-public', params: { midjourneyNijiVersion: '7' } })
    expect(useStore.getState().tasks).toHaveLength(1)
    expect(useStore.getState().tasks[0].outputImages).toHaveLength(4)
    expect(useStore.getState().tasks[0].midjourney).toMatchObject({ taskId: 'existing-public', nijiVersion: '7', phase: 'success' })
  })

  it('does not migrate a custom-provider gallery submission with an identical legacy Midjourney model name', async () => {
    const custom = { id: 'custom-mj', name: 'Custom MJ', template: 'http-image', submit: { path: 'render' } }
    const profile = createDefaultOpenAIProfile({ id: 'custom-profile', provider: 'custom-mj', apiKey: 'mock-key', model: 'Midjourney v8.2-Low' })
    useStore.setState({ settings: normalizeSettings({ ...DEFAULT_SETTINGS, customProviders: [custom], profiles: [profile], activeProfileId: profile.id } as never), params: { ...DEFAULT_PARAMS } })
    vi.mocked(callImageApi).mockResolvedValueOnce({ images: ['data:image/png;base64,custom'] })
    await submitTask()
    await vi.waitFor(() => expect(useStore.getState().tasks[0].status).toBe('done'))
    expect(useStore.getState().tasks[0]).toMatchObject({ apiProvider: 'custom-mj', apiModel: 'Midjourney v8.2-Low' })
    expect(vi.mocked(callImageApi).mock.calls[0][0].settings.model).toBe('Midjourney v8.2-Low')
  })

  it('does not regenerate Midjourney history using an unrelated profile when its original profile was removed', async () => {
    const task: TaskRecord = { id: 'mj-missing-profile', prompt: 'cup', params: { ...DEFAULT_PARAMS, midjourneyVersion: '7', size: '1:1' }, apiProvider: 'openai', apiProfileId: 'removed-profile', apiModel: 'Midjourney-全系列', midjourney: { taskId: 'original', phase: 'success' }, inputImageIds: [], outputImages: [], status: 'done', error: null, createdAt: Date.now(), finishedAt: Date.now(), elapsed: 1 }
    useStore.setState({ tasks: [task] })
    await retryTask(task)
    expect(callImageApi).not.toHaveBeenCalled()
    expect(useStore.getState().tasks).toEqual([task])
    expect(useStore.getState().showToast).toHaveBeenCalledWith(expect.stringContaining('API 配置'), 'error')
  })

  it('does not blindly resubmit when the original submission has an unknown outcome', async () => {
    const task: TaskRecord = { id: 'mj-unknown', prompt: 'a cup', params: { ...DEFAULT_PARAMS, size: '1:1' }, apiProvider: 'openai', apiProfileId: 'mj-profile', apiModel: 'Midjourney v8.2-Low', midjourney: { phase: 'unknown' }, inputImageIds: [], outputImages: [], status: 'error', error: '中断', createdAt: Date.now(), finishedAt: Date.now(), elapsed: 1 }
    useStore.setState({ tasks: [task] })
    await retryTask(task)
    expect(callImageApi).not.toHaveBeenCalled()
    expect(useStore.getState().tasks).toHaveLength(1)
    expect(useStore.getState().showToast).toHaveBeenCalledWith(expect.stringContaining('本站任务记录'), 'error')
  })

  it('allows a fresh gallery attempt after reference upload fails before submission', async () => {
    const { MidjourneyTaskError } = await import('./lib/midjourneyImageApi')
    vi.mocked(callImageApi).mockRejectedValueOnce(new MidjourneyTaskError('素材上传失败，请稍后重试'))
    await submitTask()
    await vi.waitFor(() => expect(useStore.getState().tasks[0]?.status).toBe('error'))
    const failedTask = useStore.getState().tasks[0]
    expect(failedTask.midjourney).toEqual({ taskId: undefined, phase: 'failure', recoverable: false })

    vi.mocked(callImageApi).mockResolvedValueOnce({ images: ['data:image/png;base64,retried'] })
    await retryTask(failedTask)
    await vi.waitFor(() => expect(useStore.getState().tasks[0]?.status).toBe('done'))
    expect(useStore.getState().tasks).toHaveLength(2)
    expect(callImageApi).toHaveBeenCalledTimes(2)
    expect(vi.mocked(callImageApi).mock.calls[1][0].resumeMidjourneyTaskId).toBeUndefined()
  })

  it('blocks another gallery submission after losing the creation response', async () => {
    const { MidjourneyTaskError } = await import('./lib/midjourneyImageApi')
    vi.mocked(callImageApi).mockImplementationOnce(async (opts) => {
      await opts.onMidjourneySubmitting?.()
      throw new MidjourneyTaskError('Failed to fetch')
    })
    await submitTask()
    await vi.waitFor(() => expect(useStore.getState().tasks[0]?.status).toBe('error'))
    const failedTask = useStore.getState().tasks[0]
    expect(failedTask.midjourney?.phase).toBe('unknown')

    await retryTask(failedTask)
    expect(callImageApi).toHaveBeenCalledTimes(1)
    expect(useStore.getState().tasks).toHaveLength(1)
    expect(useStore.getState().showToast).toHaveBeenCalledWith(expect.stringContaining('本站任务记录'), 'error')
  })

  it('regenerates old Midjourney history with the formal model and compatible parameters', async () => {
    const task: TaskRecord = { id: 'mj-old', prompt: 'a cup', params: { ...DEFAULT_PARAMS, size: '9:21', midjourneyHd: true, midjourneyQuality: '0.5' }, apiProvider: 'openai', apiProfileId: 'mj-profile', apiModel: 'Midjourney v8.2-High', midjourney: { taskId: 'old-id', phase: 'success' }, inputImageIds: [], outputImages: [], status: 'done', error: null, createdAt: Date.now(), finishedAt: Date.now(), elapsed: 1 }
    useStore.setState({ tasks: [task] })
    vi.mocked(callImageApi).mockResolvedValueOnce({ images: ['data:image/png;base64,new'] })
    await retryTask(task)
    await vi.waitFor(() => expect(useStore.getState().tasks[0].status).toBe('done'))
    expect(vi.mocked(callImageApi).mock.calls[0][0]).toMatchObject({ settings: { model: 'Midjourney-全系列' }, params: { size: '1:1', midjourneyVersion: '8.2' } })
    expect(useStore.getState().tasks[0].midjourney?.taskId).not.toBe('old-id')
  })

  it.each(['generate_image', 'generate_image_batch'])('persists the public task and all images in Agent %s', async (name) => {
    useStore.setState({ appMode: 'agent' })
    vi.mocked(callAgentResponsesApi).mockResolvedValueOnce({ text: '', images: [], outputItems: [{ type: 'function_call', name, call_id: 'mj-tool', arguments: JSON.stringify(name === 'generate_image' ? { id: 'cup', prompt: 'cup' } : { images: [{ id: 'cup', prompt: 'cup' }] }) }] })
      .mockResolvedValueOnce({ text: 'done', images: [], outputItems: [] })
    vi.mocked(callImageApi).mockImplementationOnce(async (opts) => {
      await opts.onMidjourneySubmitting?.()
      await opts.onMidjourneyTaskEnqueued?.({ taskId: 'agent-public' })
      expect((await getAllTasks()).some(task => task.midjourney?.taskId === 'agent-public')).toBe(true)
      return { images: Array.from({ length: 5 }, (_, i) => `data:image/png;base64,agent${i}`) }
    })
    await submitAgentMessage()
    await vi.waitFor(() => expect(useStore.getState().tasks[0]?.status).toBe('done'))
    expect(useStore.getState().tasks[0]).toMatchObject({ apiModel: 'Midjourney-全系列', midjourney: { taskId: 'agent-public', phase: 'success', version: '8.2' } })
    expect(useStore.getState().tasks[0].outputImages).toHaveLength(5)
    expect(callImageApi).toHaveBeenCalledTimes(1)
  })

  it('preserves a Niji version when regenerating an Agent message after changing the current model', async () => {
    useStore.setState(state => ({ appMode: 'agent', params: { ...state.params, midjourneyVersion: undefined, midjourneyNijiVersion: '6' } }))
    let calls = 0
    vi.mocked(callAgentResponsesApi).mockImplementation(async () => ++calls % 2
      ? { text: '', images: [], outputItems: [{ type: 'function_call', name: 'generate_image', call_id: `mj-version-${calls}`, arguments: '{"id":"cup","prompt":"cup"}' }] }
      : { text: 'done', images: [], outputItems: [] })
    vi.mocked(callImageApi).mockImplementation(async opts => {
      await opts.onMidjourneyTaskEnqueued?.({ taskId: `version-task-${calls}` })
      return { images: ['data:image/png;base64,niji'] }
    })
    await submitAgentMessage()
    await vi.waitFor(() => expect(useStore.getState().agentConversations[0]?.rounds[0]?.status).toBe('done'))
    const conversation = useStore.getState().agentConversations[0]
    expect(useStore.getState().tasks[0]).toMatchObject({ params: { midjourneyNijiVersion: '6' }, midjourney: { nijiVersion: '6' } })
    useStore.setState(state => ({ settings: normalizeSettings({ ...state.settings, agentImageModel: 'gpt-image-2' }), params: { ...DEFAULT_PARAMS } }))
    await regenerateAgentAssistantMessage(conversation.id, conversation.rounds[0].id)
    await vi.waitFor(() => expect(callImageApi).toHaveBeenCalledTimes(2))
    expect(vi.mocked(callImageApi).mock.calls[1][0]).toMatchObject({ settings: { model: 'Midjourney-全系列' }, params: { midjourneyNijiVersion: '6' } })
    expect(vi.mocked(callImageApi).mock.calls[1][0].params.midjourneyVersion).toBeUndefined()
    await vi.waitFor(() => expect(useStore.getState().tasks[0].status).toBe('done'))
  })

  it('reuses and regenerates a saved non-default Midjourney version without touching historical task IDs', async () => {
    const task: TaskRecord = { id: 'mj-version-history', prompt: 'cup', params: { ...DEFAULT_PARAMS, size: '16:9', midjourneyVersion: '5.2' }, apiProvider: 'openai', apiProfileId: 'mj-profile', apiModel: 'Midjourney-全系列', midjourney: { taskId: 'parent-original', version: '5.2', phase: 'success' }, inputImageIds: [], outputImages: [], status: 'done', error: null, createdAt: Date.now(), finishedAt: Date.now(), elapsed: 1 }
    useStore.setState({ tasks: [task] })
    await reuseConfig(task)
    expect(useStore.getState().params).toMatchObject({ midjourneyVersion: '5.2' })
    vi.mocked(callImageApi).mockResolvedValueOnce({ images: ['data:image/png;base64,version'] })
    await retryTask(task)
    await vi.waitFor(() => expect(useStore.getState().tasks[0].status).toBe('done'))
    expect(vi.mocked(callImageApi).mock.calls[0][0].params.midjourneyVersion).toBe('5.2')
    expect(vi.mocked(callImageApi).mock.calls[0][0].resumeMidjourneyTaskId).toBeUndefined()
    expect(task.midjourney?.taskId).toBe('parent-original')
  })

  it('prevents another paid Agent submission after losing the creation response', async () => {
    const { MidjourneyTaskError } = await import('./lib/midjourneyImageApi')
    useStore.setState({ appMode: 'agent' })
    vi.mocked(callAgentResponsesApi).mockResolvedValueOnce({ text: '', images: [], outputItems: [{ type: 'function_call', name: 'generate_image', call_id: 'mj-lost-response', arguments: JSON.stringify({ id: 'cup', prompt: 'cup' }) }] })
      .mockResolvedValueOnce({ text: 'connection lost', images: [], outputItems: [] })
    vi.mocked(callImageApi).mockImplementationOnce(async (opts) => {
      await opts.onMidjourneySubmitting?.()
      throw new MidjourneyTaskError('Failed to fetch')
    })
    await submitAgentMessage()
    await vi.waitFor(() => expect(useStore.getState().tasks[0]?.status).toBe('error'))
    const task = useStore.getState().tasks[0]
    expect(task.midjourney?.phase).toBe('unknown')
    await retryTask(task)
    expect(callImageApi).toHaveBeenCalledTimes(1)
    expect(useStore.getState().tasks).toHaveLength(1)
    expect(useStore.getState().showToast).toHaveBeenCalledWith(expect.stringContaining('本站任务记录'), 'error')
  })
})

describe('image 2.6 formats in stored tasks', () => {
  beforeEach(async () => {
    const profile = createDefaultOpenAIProfile({ id: 'formats', apiKey: 'key', model: 'gpt-image-2.6-sunburst-1k' })
    useStore.setState({
      settings: normalizeSettings({ ...DEFAULT_SETTINGS, profiles: [profile], activeProfileId: profile.id }),
      appMode: 'gallery', tasks: [], agentConversations: [], prompt: 'original prompt', inputImages: [], maskDraft: null,
      params: { ...DEFAULT_PARAMS }, reusedTaskApiProfileId: null, reusedTaskApiProfileMissing: false,
      showToast: vi.fn(), setConfirmDialog: vi.fn(),
    })
    vi.mocked(callImageApi).mockClear()
    await clearImages()
  })

  afterEach(() => { vi.unstubAllGlobals() })

  it('retains a PNG returned for SVG but reports the format mismatch', async () => {
    const dataUrl = 'data:image/png;base64,iVBORw0KGgo='
    vi.mocked(callImageApi).mockResolvedValueOnce({ images: [dataUrl], actualParams: { output_format: 'svg' }, actualParamsList: [{ output_format: 'svg' }], revisedPrompts: [] })
    useStore.setState({ params: { ...DEFAULT_PARAMS, output_format: 'svg' } })
    await submitTask()
    await vi.waitFor(() => expect(useStore.getState().tasks[0]?.status).not.toBe('running'))
    const created = useStore.getState().tasks[0]
    expect(created.status).toBe('error')
    expect(created.error).toContain('PNG')
    expect(created.actualParams?.output_format).toBe('png')
    expect(created.actualParamsByImage?.[created.outputImages[0]]?.output_format).toBe('png')
    expect(await getImage(created.outputImages[0])).toMatchObject({ dataUrl })
  })

  it('retains a single-frame GIF but reports that the requested animation failed', async () => {
    const dataUrl = 'data:image/gif;base64,R0lGODlhAgACAIEAAP8AAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQAFAAAACwAAAAAAgACAAAIBgABCAQQEAA7'
    vi.mocked(callImageApi).mockResolvedValueOnce({ images: [dataUrl], actualParams: {}, actualParamsList: [], revisedPrompts: [] })
    useStore.setState({ params: { ...DEFAULT_PARAMS, output_format: 'gif', frame_count: 9 } })
    await submitTask()
    await vi.waitFor(() => expect(useStore.getState().tasks[0]?.status).not.toBe('running'))
    const created = useStore.getState().tasks[0]
    expect(created.status).toBe('error')
    expect(created.error).toContain('1 帧')
    expect(created.actualParams?.frame_count).toBe(1)
    expect(await getImage(created.outputImages[0])).toMatchObject({ dataUrl })
    expect(useStore.getState().showToast).not.toHaveBeenCalledWith(expect.stringContaining('生成完成'), 'success')
  })

  it('does not label an uninspectable remote GIF as a malformed file', async () => {
    const url = 'https://example.com/animated.gif'
    vi.mocked(callImageApi).mockResolvedValueOnce({ images: [url], rawImageUrls: [url], actualParams: {}, actualParamsList: [], revisedPrompts: [] })
    useStore.setState({ params: { ...DEFAULT_PARAMS, output_format: 'gif' } })
    await submitTask()
    await vi.waitFor(() => expect(useStore.getState().tasks[0]?.status).not.toBe('running'))
    expect(useStore.getState().tasks[0].status).toBe('done')
    expect(useStore.getState().tasks[0].actualParams?.frame_count).toBeUndefined()
  })

  it.each(['svg', 'gif'] as const)('preserves transparent %s output and requests native transparency', async (format) => {
    const dataUrl = format === 'svg' ? 'data:image/svg+xml;base64,PHN2Zy8+' : 'data:image/gif;base64,R0lGODlhAgACAIEAAP8AAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQAFAAAACwAAAAAAgACAAAIBgABCAQQEAAh+QQBFAABACwAAAAAAgACAIEAAP8AAAAAAAAAAAAIBgABCAQQEAA7'
    vi.mocked(callImageApi).mockResolvedValueOnce({ images: [dataUrl], actualParams: {}, actualParamsList: [], revisedPrompts: [] })
    useStore.setState({ params: { ...DEFAULT_PARAMS, output_format: format, transparent_output: true } })
    await submitTask()
    await vi.waitFor(() => expect(useStore.getState().tasks[0]?.status).toBe('done'))

    const created = useStore.getState().tasks[0]
    expect(created.params).toMatchObject({ output_format: format, transparent_output: true })
    expect(created.transparentOutput).toBeUndefined()
    expect(created.transparentOriginalImages).toBeUndefined()
    expect(await getImage(created.outputImages[0])).toMatchObject({ dataUrl })
    if (format === 'gif') expect(created.actualParams).toMatchObject({ frame_count: 2, frame_duration_ms: 200 })
    expect(vi.mocked(callImageApi).mock.calls[0][0]).toMatchObject({ nativeTransparentBackground: true, prompt: 'original prompt' })
  })

  it('retains native transparent GIF settings when retrying a historical task', async () => {
    await retryTask(task({ params: { ...DEFAULT_PARAMS, output_format: 'gif', transparent_output: true, frame_count: 12, frame_duration_ms: 400 } }))
    await vi.waitFor(() => expect(callImageApi).toHaveBeenCalled())
    expect(useStore.getState().tasks[0].params).toMatchObject({ output_format: 'gif', transparent_output: true, frame_count: 12, frame_duration_ms: 400 })
    expect(vi.mocked(callImageApi).mock.calls[0][0]).toMatchObject({ nativeTransparentBackground: true })
  })

  it('fills missing historical fields with defaults rather than the current draft values', async () => {
    const { complexity: _complexity, frame_count: _frameCount, frame_duration_ms: _duration, ...oldParams } = DEFAULT_PARAMS
    useStore.setState({ params: { ...DEFAULT_PARAMS, complexity: 'high', frame_count: 16, frame_duration_ms: 1000 } })
    await reuseConfig(task({ params: oldParams as typeof DEFAULT_PARAMS }))
    expect(useStore.getState().params).toMatchObject({ complexity: 'auto', frame_count: 9, frame_duration_ms: 200 })
  })

  it.each(['gif', 'svg'] as const)('normalizes %s historical Agent output to a bitmap when reusing', async (format) => {
    await reuseConfig(task({ sourceMode: 'agent', params: { ...DEFAULT_PARAMS, output_format: format } }))
    expect(useStore.getState().params.output_format).toBe('png')
  })

  it.each([
    ['svg-base64', 'data:image/svg+xml;base64,PHN2Zy8+', 'svg', '<svg/>'],
    ['svg-text', 'data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E', 'svg', '<svg/>'],
    ['gif', 'data:image/gif;base64,R0lGODlh', 'gif', 'GIF89a'],
  ])('exports and imports legacy %s archives with original format', async (id, dataUrl, extension, contents) => {
    await putImage({ id, dataUrl })
    await putImageThumbnail({ id, thumbnailDataUrl: 'data:image/png;base64,YQ==', width: 1, height: 1, thumbnailVersion: 2 })
    let archiveBlob: Blob | undefined
    vi.stubGlobal('URL', { createObjectURL: (blob: Blob) => { archiveBlob = blob; return 'blob:backup' }, revokeObjectURL: vi.fn() })
    vi.stubGlobal('document', { createElement: () => ({ click: vi.fn() }) })
    await exportData({ exportConfig: false, exportTasks: true })
    expect(archiveBlob).toBeDefined()
    const bytes = new Uint8Array(await archiveBlob!.arrayBuffer())
    const files = unzipSync(bytes)
    expect(strFromU8(files[`images/${id}.${extension}`])).toBe(contents)
    const imported = await importData({ arrayBuffer: () => archiveBlob!.arrayBuffer() } as File, { importConfig: false, importTasks: true })
    expect(imported).toBe(true)
    expect((await getImage(id))?.dataUrl).toBe(`data:image/${extension === 'svg' ? 'svg+xml' : 'gif'};base64,${btoa(contents)}`)
  })
})

describe('error toast messages', () => {
  it('drops long error detail after the failure title', () => {
    expect(getErrorToastMessage('Agent 请求失败：接口拒绝了很长的提示词内容')).toBe('Agent 请求失败')
  })

  it('uses a generic message for long raw errors without a title', () => {
    expect(getErrorToastMessage(`invalid request ${'x'.repeat(90)}`)).toBe('操作失败，请查看详情')
  })
})

function agentConversation(overrides: Partial<AgentConversation> = {}): AgentConversation {
  return {
    id: 'conversation-a',
    title: '新对话',
    activeRoundId: null,
    createdAt: 1,
    updatedAt: 1,
    rounds: [],
    messages: [],
    ...overrides,
  }
}

function task(overrides: Partial<TaskRecord> = {}): TaskRecord {
  return {
    id: 'task-a',
    prompt: 'prompt',
    params: { ...DEFAULT_PARAMS },
    inputImageIds: [],
    maskTargetImageId: null,
    maskImageId: null,
    outputImages: [],
    status: 'done',
    error: null,
    createdAt: 1,
    finishedAt: 2,
    elapsed: 1,
    ...overrides,
  }
}

function importFile(data: ExportData): File {
  const zipped = zipSync({ 'manifest.json': strToU8(JSON.stringify(data)) })
  const buffer = zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength)
  return { arrayBuffer: async () => buffer } as File
}

describe('mask draft lifecycle in store actions', () => {
  beforeEach(() => {
    useStore.setState({
      settings: { ...DEFAULT_SETTINGS, apiKey: 'test-key' },
      prompt: 'prompt',
      inputImages: [],
      maskDraft: null,
      maskEditorImageId: null,
      params: { ...DEFAULT_PARAMS },
      tasks: [],
      detailTaskId: null,
      lightboxImageId: null,
      lightboxImageList: [],
      showSettings: false,
      toast: null,
      confirmDialog: null,
      showToast: vi.fn(),
      setConfirmDialog: vi.fn(),
    })
  })

  it('preserves an existing mask when quick edit-output adds outputs as references', async () => {
    const maskDraft = {
      targetImageId: imageA.id,
      maskDataUrl: 'data:image/png;base64,mask',
      updatedAt: 1,
    }
    useStore.setState({
      inputImages: [imageA],
      maskDraft,
    })

    await editOutputs(task({ outputImages: [imageA.id] }))

    expect(useStore.getState().maskDraft).toEqual(maskDraft)
  })

  it('clears an invalid mask draft when submit cannot find the mask target image', async () => {
    useStore.setState({
      inputImages: [imageA],
      maskDraft: {
        targetImageId: 'missing-image',
        maskDataUrl: 'data:image/png;base64,mask',
        updatedAt: 1,
      },
    })

    await submitTask()

    expect(useStore.getState().maskDraft).toBeNull()
  })

  it('shows a submitted toast after creating a gallery task', async () => {
    await submitTask()

    const state = useStore.getState()
    expect(state.tasks).toHaveLength(1)
    expect(state.showToast).toHaveBeenCalledWith('任务已提交', 'success')
  })

  it('normalizes Nano Banana Pro aliases to gemini-3-pro-image-preview before request', async () => {
    vi.mocked(callImageApi).mockClear()
    useStore.setState({
      settings: normalizeSettings({
        ...DEFAULT_SETTINGS,
        apiKey: 'test-key',
        model: 'Nano_Banana_Pro',
        profiles: DEFAULT_SETTINGS.profiles.map((profile) => ({
          ...profile,
          apiKey: 'test-key',
          model: 'Nano_Banana_Pro',
        })),
      }),
    })

    await submitTask()
    await new Promise((resolve) => setTimeout(resolve, 0))

    const createdTask = useStore.getState().tasks[0]
    expect(createdTask.apiModel).toBe('gemini-3-pro-image-preview')
    const firstCallSettings = vi.mocked(callImageApi).mock.calls[0]?.[0]?.settings
    expect(firstCallSettings?.model).toBe('gemini-3-pro-image-preview')
  })

  it('splits gallery n > 1 into multiple independent single-image tasks', async () => {
    vi.mocked(callImageApi).mockClear()
    useStore.setState({
      params: { ...DEFAULT_PARAMS, n: 2 },
    })

    await submitTask()
    await new Promise((resolve) => setTimeout(resolve, 0))

    const createdTasks = useStore.getState().tasks.slice(0, 2)
    expect(createdTasks).toHaveLength(2)
    expect(createdTasks.every((task) => task.params.n === 1)).toBe(true)
    expect(vi.mocked(callImageApi)).toHaveBeenCalledTimes(2)
  })

  it('splits gallery GPT-Image-2(VIP) n > 1 into independent responses tasks', async () => {
    vi.mocked(callImageApi).mockClear()
    useStore.setState({
      settings: {
        ...DEFAULT_SETTINGS,
        apiKey: 'test-key',
        model: 'gpt-5.5',
        apiMode: 'responses',
        profiles: DEFAULT_SETTINGS.profiles.map((profile) => ({
          ...profile,
          apiKey: 'test-key',
          model: 'gpt-5.5',
          apiMode: 'responses',
        })),
      },
      params: { ...DEFAULT_PARAMS, n: 2 },
    })

    await submitTask()
    await new Promise((resolve) => setTimeout(resolve, 0))

    const createdTasks = useStore.getState().tasks.slice(0, 2)
    expect(createdTasks).toHaveLength(2)
    expect(createdTasks.every((task) => task.params.n === 1)).toBe(true)
    expect(createdTasks.every((task) => task.apiMode === 'responses')).toBe(true)
    expect(createdTasks.every((task) => task.apiModel === 'gpt-5.5')).toBe(true)
    expect(vi.mocked(callImageApi)).toHaveBeenCalledTimes(2)
    expect(
      vi.mocked(callImageApi).mock.calls.every((call) =>
        call[0]?.sourceMode === 'gallery' &&
        call[0]?.settings.apiMode === 'responses' &&
        call[0]?.settings.model === 'gpt-5.5',
      ),
    ).toBe(true)
  })

  it('stores independent Gemini request parameters when creating a gallery task', async () => {
    useStore.setState({
      settings: {
        ...DEFAULT_SETTINGS,
        apiKey: 'test-key',
        model: 'gemini-3-pro-image-preview',
        profiles: DEFAULT_SETTINGS.profiles.map((profile) => ({
          ...profile,
          apiKey: 'test-key',
          model: 'gemini-3-pro-image-preview',
        })),
      },
      params: {
        ...DEFAULT_PARAMS,
        size: '2480x3312',
      },
    })

    await submitTask()

    const createdTask = useStore.getState().tasks[0]
    expect(createdTask.params.geminiAspectRatio).toBe('3:4')
    expect(createdTask.params.geminiImageSize).toBe('2K')
    expect(createdTask.params.geminiOutputPixels).toBe(getGeminiOutputPixels('3:4', '2K'))
    expect(createdTask.params.size).toBe(getGeminiOutputPixels('3:4', '2K'))
  })

  it('keeps transparent background enabled for non-Gemini PNG gallery tasks', async () => {
    vi.mocked(callImageApi).mockClear()
    useStore.setState({
      settings: normalizeSettings({
        ...DEFAULT_SETTINGS,
        apiKey: 'test-key',
        model: 'gpt-image-2',
        profiles: DEFAULT_SETTINGS.profiles.map((profile) => ({
          ...profile,
          apiKey: 'test-key',
          model: 'gpt-image-2',
        })),
      }),
      params: { ...DEFAULT_PARAMS, transparent_output: true, output_format: 'png' },
    })

    await submitTask()
    await new Promise((resolve) => setTimeout(resolve, 0))

    const createdTask = useStore.getState().tasks[0]
    expect(createdTask.params.transparent_output).toBe(true)
    expect(createdTask.transparentOutput).toBe(true)
    expect(createdTask.transparentPrompt).toContain('[背景指令]')
    expect(vi.mocked(callImageApi).mock.calls[0]?.[0]?.prompt).toContain('[背景指令]')
  })

  it('turns transparent background off for Gemini gallery tasks', async () => {
    vi.mocked(callImageApi).mockClear()
    useStore.setState({
      settings: {
        ...DEFAULT_SETTINGS,
        apiKey: 'test-key',
        model: 'gemini-3-pro-image-preview',
        profiles: DEFAULT_SETTINGS.profiles.map((profile) => ({
          ...profile,
          apiKey: 'test-key',
          model: 'gemini-3-pro-image-preview',
        })),
      },
      params: { ...DEFAULT_PARAMS, transparent_output: true, output_format: 'png' },
    })

    await submitTask()
    await new Promise((resolve) => setTimeout(resolve, 0))

    const createdTask = useStore.getState().tasks[0]
    expect(createdTask.params.transparent_output).toBe(false)
    expect(createdTask.transparentOutput).toBeUndefined()
    expect(vi.mocked(callImageApi).mock.calls[0]?.[0]?.prompt).not.toContain('[背景指令]')
  })

  it('preserves selected image mentions when replacing a mask target with an equivalent image id', () => {
    const replacement = { id: 'image-a-replacement', dataUrl: imageA.dataUrl }
    const prompt = `参考 ${getSelectedImageMentionLabel(0)} 生成`
    useStore.setState({
      prompt,
      inputImages: [imageA, imageB],
    })

    useStore.getState().setInputImages([replacement, imageB], {
      equivalentImageIds: { [imageA.id]: replacement.id },
    })

    const state = useStore.getState()
    expect(state.inputImages.map((img) => img.id)).toEqual([replacement.id, imageB.id])
    expect(state.prompt).toBe(prompt)
  })
})

describe('image thumbnail cache fallback', () => {
  beforeEach(async () => {
    await clearImages()
  })

  it('uses the stored remote image URL as a visible fallback when no generated thumbnail exists', async () => {
    const imageUrl = 'https://visionary.beer/api/generations/result.png'
    await putImage({ id: 'remote-image', dataUrl: imageUrl })

    await expect(ensureImageThumbnailCached('remote-image')).resolves.toEqual({
      dataUrl: imageUrl,
    })
  })
})

describe('failed task cleanup', () => {
  beforeEach(() => {
    useStore.setState({
      tasks: [],
      selectedTaskIds: [],
      inputImages: [],
      galleryInputDraft: null,
      showToast: vi.fn(),
    })
  })

  it('removes only failed tasks', async () => {
    const failed = task({ id: 'task-failed', status: 'error', outputImages: ['out-failed'] })
    const done = task({ id: 'task-done', status: 'done', outputImages: ['out-done'] })
    useStore.setState({ tasks: [failed, done] })
    await putDbTask(failed)
    await putDbTask(done)

    await clearFailedTasks()

    expect(useStore.getState().tasks.map((item) => item.id)).toEqual(['task-done'])
  })
})

describe('upscale output limit at submit time', () => {
  const image = { id: 'big-image', dataUrl: 'data:image/png;base64,big' }

  // This block stores an image in the shared fake IndexedDB. Leave it empty afterwards, otherwise a later
  // initStore() test finds an image with no thumbnail and takes the idle-callback path, which needs a DOM.
  afterEach(async () => {
    await clearImages()
    useStore.setState({ tasks: [], toast: null })
  })

  beforeEach(async () => {
    vi.mocked(upscaleImage).mockClear()
    vi.mocked(getImageDimensions).mockResolvedValue({ width: 3840, height: 2160 })
    await putImage({ id: image.id, dataUrl: image.dataUrl, createdAt: 1 } as never)
    useStore.setState({
      tasks: [],
      toast: null,
      settings: normalizeSettings({
        ...DEFAULT_SETTINGS,
        apiKey: 'sk-test',
        profiles: DEFAULT_SETTINGS.profiles.map((profile) => ({ ...profile, apiKey: 'sk-test' })),
      }),
    })
  })

  it('refuses a 4K image at 8x: no task is created and nothing is sent to the relay', async () => {
    const id = await submitUpscaleTask({ imageId: image.id, params: { model: 'upscale-standard', factor: 8, format: 'jpg' } })
    expect(id).toBeNull()
    expect(useStore.getState().tasks).toHaveLength(0)
    expect(upscaleImage).not.toHaveBeenCalled()
  })

  it('tells the user how far this image can go', async () => {
    const showToast = vi.fn()
    useStore.setState({ showToast })
    await submitUpscaleTask({ imageId: image.id, params: { model: 'upscale-standard', factor: 8, format: 'jpg' } })
    expect(showToast).toHaveBeenCalledTimes(1)
    const [message, type] = showToast.mock.calls[0]
    expect(type).toBe('error')
    expect(message).toContain('最多放大 3 倍')
    expect(message).toContain('100 百万像素')
  })

  it('lets the same image through at a factor inside the limit', async () => {
    // Resolve the (mocked) relay call so the task finishes inside the test instead of polling on afterwards.
    vi.mocked(upscaleImage).mockResolvedValueOnce({ image: 'data:image/png;base64,out', rawUrl: '' })
    const id = await submitUpscaleTask({ imageId: image.id, params: { model: 'upscale-standard', factor: 3, format: 'jpg' } })
    expect(id).toBeTruthy()
    expect(useStore.getState().tasks).toHaveLength(1)
    await vi.waitFor(() => expect(upscaleImage).toHaveBeenCalledTimes(1))
    await vi.waitFor(() => expect(useStore.getState().tasks[0].status).toBe('done'))
  })

  it('does not send anything when the image size cannot be read', async () => {
    vi.mocked(getImageDimensions).mockRejectedValueOnce(new Error('bad image'))
    const id = await submitUpscaleTask({ imageId: image.id, params: { model: 'upscale-standard', factor: 2, format: 'jpg' } })
    expect(id).toBeNull()
    expect(useStore.getState().tasks).toHaveLength(0)
    expect(upscaleImage).not.toHaveBeenCalled()
  })

  it('also blocks the creative model on an image too large for 2x', async () => {
    vi.mocked(getImageDimensions).mockResolvedValue({ width: 8000, height: 8000 })
    const id = await submitUpscaleTask({ imageId: image.id, params: { model: 'upscale-creative', factor: 2, format: null } })
    expect(id).toBeNull()
    expect(upscaleImage).not.toHaveBeenCalled()
  })
})

describe('upscale tasks after a restart', () => {
  const upscale = { model: 'upscale-standard' as const, factor: 2, format: 'jpg' as const }

  it('leaves a submitted upscale task alone so it resumes by its remote id instead of being charged again', () => {
    const submitted = task({ id: 'u1', status: 'running', upscale: { ...upscale, remoteTaskId: 'task_abc' } })
    expect(markInterruptedOpenAIRunningTasks([submitted], 10_000).interruptedTasks).toEqual([])
    const result = markInterruptedUpscaleTasks([submitted], 10_000)
    expect(result.interruptedTasks).toEqual([])
    expect(result.tasks[0]).toEqual(submitted)
  })

  it('marks an upscale task that never reached the relay as interrupted (nothing was charged)', () => {
    const unsent = task({ id: 'u2', status: 'running', createdAt: 1_000, upscale })
    const result = markInterruptedUpscaleTasks([unsent], 10_000)
    expect(result.interruptedTasks.map((item) => item.id)).toEqual(['u2'])
    expect(result.tasks[0]).toMatchObject({ status: 'error', error: expect.stringContaining('请求中断'), finishedAt: 10_000, elapsed: 9_000 })
  })

  it('does not touch finished upscale tasks or ordinary tasks', () => {
    const done = task({ id: 'u3', status: 'done', upscale })
    const ordinary = task({ id: 'o1', status: 'running' })
    expect(markInterruptedUpscaleTasks([done, ordinary], 10_000).tasks).toEqual([done, ordinary])
  })
})

describe('interrupted OpenAI running tasks', () => {
  it('marks legacy and OpenAI running tasks as interrupted', () => {
    const now = 10_000
    const legacyRunning = task({ id: 'legacy-running', status: 'running', createdAt: 1_000, finishedAt: null, elapsed: null })
    const openAIRunning = task({ id: 'openai-running', apiProvider: 'openai', status: 'running', createdAt: 2_000, finishedAt: null, elapsed: null })
    const falRunning = task({ id: 'fal-running', apiProvider: 'fal', status: 'running', createdAt: 3_000, finishedAt: null, elapsed: null })
    const customAsyncRunning = task({ id: 'custom-running', apiProvider: 'custom-provider', customTaskId: 'task-1', status: 'running', createdAt: 4_000, finishedAt: null, elapsed: null })
    const doneTask = task({ id: 'done-task', apiProvider: 'openai', status: 'done' })

    const result = markInterruptedOpenAIRunningTasks([legacyRunning, openAIRunning, falRunning, customAsyncRunning, doneTask], now)

    expect(result.interruptedTasks.map((item) => item.id)).toEqual(['legacy-running', 'openai-running'])
    expect(result.tasks.find((item) => item.id === 'legacy-running')).toMatchObject({
      status: 'error',
      error: expect.stringContaining('请求中断'),
      finishedAt: now,
      elapsed: 9_000,
    })
    expect(result.tasks.find((item) => item.id === 'openai-running')).toMatchObject({
      status: 'error',
      error: expect.stringContaining('请求中断'),
      finishedAt: now,
      elapsed: 8_000,
    })
    expect(result.tasks.find((item) => item.id === 'fal-running')).toEqual(falRunning)
    expect(result.tasks.find((item) => item.id === 'custom-running')).toEqual(customAsyncRunning)
    expect(result.tasks.find((item) => item.id === 'done-task')).toEqual(doneTask)
  })
})

describe('input persistence setting', () => {
  beforeEach(() => {
    useStore.setState({
      settings: { ...DEFAULT_SETTINGS },
      appMode: 'gallery',
      prompt: 'prompt',
      inputImages: [imageA],
      galleryInputDraft: null,
      dismissedCodexCliPrompts: [],
    })
  })

  it('persists input when restart input restore is enabled', () => {
    const persisted = getPersistedState(useStore.getState())

    expect(persisted.prompt).toBe('prompt')
    expect(persisted.inputImages).toEqual([{ id: imageA.id, dataUrl: '' }])
  })

  it('omits input when restart input restore is disabled', () => {
    useStore.setState({ settings: { ...DEFAULT_SETTINGS, persistInputOnRestart: false } })

    const persisted = getPersistedState(useStore.getState())

    expect(persisted).not.toHaveProperty('prompt')
    expect(persisted).not.toHaveProperty('inputImages')
  })

  it('writes empty input when persisted input is cleared', () => {
    useStore.setState({ prompt: '', inputImages: [] })

    const persisted = getPersistedState(useStore.getState())

    expect(persisted.prompt).toBe('')
    expect(persisted.inputImages).toEqual([])
  })
})

describe('agent conversation persistence', () => {
  beforeEach(async () => {
    await clearAgentConversations()
  })

  it('omits agent conversations from localStorage state', () => {
    const conversation = agentConversation({
      rounds: [{
        id: 'round-a',
        index: 1,
        parentRoundId: null,
        userMessageId: 'user-a',
        assistantMessageId: 'assistant-a',
        prompt: '画一张图',
        inputImageIds: [],
        outputTaskIds: ['task-a'],
        responseOutput: [
          { type: 'message', content: [{ type: 'output_text', text: '已生成图片。' }] },
          { type: 'image_generation_call', id: 'image-call-a', result: 'large-base64-a' },
          { type: 'image_generation_call', id: 'image-call-b', result: { b64_json: 'large-base64-b', base64: 'large-base64-c', image: 'large-base64-d', data: 'large-base64-e' } },
        ],
        status: 'done',
        error: null,
        createdAt: 1,
        finishedAt: 2,
      }],
      messages: [
        { id: 'user-a', role: 'user', content: '画一张图', roundId: 'round-a', createdAt: 1 },
        { id: 'assistant-a', role: 'assistant', content: '已生成图片。', roundId: 'round-a', outputTaskIds: ['task-a'], createdAt: 2 },
      ],
    })
    useStore.setState({ agentConversations: [conversation] })

    const persisted = getPersistedState(useStore.getState())
    const serializedPersisted = JSON.stringify(persisted)

    expect('agentConversations' in persisted).toBe(false)
    expect(serializedPersisted).not.toContain('image_generation_call')
    expect(serializedPersisted).not.toContain('large-base64')
    expect(JSON.stringify(useStore.getState().agentConversations)).toContain('large-base64-a')
  })

  it('loads agent conversations from IndexedDB and migrates legacy localStorage conversations', async () => {
    const storedConversation = agentConversation({ id: 'stored-conversation', createdAt: 1, updatedAt: 1 })
    const legacyConversation = agentConversation({ id: 'legacy-conversation', createdAt: 2, updatedAt: 2 })
    await putAgentConversation(storedConversation)
    useStore.setState({ agentConversations: [legacyConversation], activeAgentConversationId: legacyConversation.id })

    await initStore()

    const state = useStore.getState()
    const stored = await getAllAgentConversations()
    expect(state.agentConversations.map((conversation) => conversation.id)).toEqual(['stored-conversation', 'legacy-conversation'])
    expect(state.activeAgentConversationId).toBe('legacy-conversation')
    expect(stored.map((conversation) => conversation.id)).toEqual(['stored-conversation', 'legacy-conversation'])
  })

  it('strips generated image payloads from legacy task raw payloads during startup migration', async () => {
    await putDbTask(task({
      id: 'legacy-task',
      outputImages: ['image-live'],
      rawResponsePayload: JSON.stringify({
        output: [{ type: 'image_generation_call', id: 'image-call-a', result: 'legacy-task-base64' }],
      }),
    }))

    await initStore()

    const storedTasks = await getAllTasks()
    const serializedStoredTasks = JSON.stringify(storedTasks)
    expect(serializedStoredTasks).toContain('image_generation_call')
    expect(serializedStoredTasks).not.toContain('legacy-task-base64')
  })

  it('keeps agent conversations created while initStore is loading', async () => {
    const legacyConversation = agentConversation({ id: 'legacy-conversation', createdAt: 1, updatedAt: 1 })
    const earlyConversation = agentConversation({ id: 'early-conversation', createdAt: 2, updatedAt: 2 })
    useStore.setState({ agentConversations: [legacyConversation], activeAgentConversationId: legacyConversation.id })

    const initPromise = initStore()
    useStore.setState({ agentConversations: [legacyConversation, earlyConversation], activeAgentConversationId: earlyConversation.id })
    await initPromise

    const state = useStore.getState()
    const stored = await getAllAgentConversations()
    expect(state.agentConversations.map((conversation) => conversation.id)).toEqual(['legacy-conversation', 'early-conversation'])
    expect(state.activeAgentConversationId).toBe('early-conversation')
    expect(stored.map((conversation) => conversation.id)).toEqual(['legacy-conversation', 'early-conversation'])
  })

  it('restores active conversation and draft when localStorage no longer stores conversations', async () => {
    const storedConversation = agentConversation({ id: 'stored-conversation', createdAt: 1, updatedAt: 1 })
    useStore.setState({
      appMode: 'agent',
      agentConversations: [],
      activeAgentConversationId: storedConversation.id,
      agentInputDrafts: {
        [storedConversation.id]: {
          prompt: '未发送草稿',
          inputImages: [],
          maskDraft: null,
          maskEditorImageId: null,
          updatedAt: Date.now(),
        },
      },
      prompt: '',
      inputImages: [],
      maskDraft: null,
      maskEditorImageId: null,
    })
    await putAgentConversation(storedConversation)

    await initStore()

    const state = useStore.getState()
    expect(state.agentConversations.map((conversation) => conversation.id)).toEqual(['stored-conversation'])
    expect(state.activeAgentConversationId).toBe('stored-conversation')
    expect(state.agentInputDrafts['stored-conversation']?.prompt).toBe('未发送草稿')
    expect(state.prompt).toBe('未发送草稿')
  })

  it('strips generated image payloads when migrating old persisted state', () => {
    const migrated = migratePersistedState({
      settings: { ...DEFAULT_SETTINGS },
      agentConversations: [agentConversation({
        rounds: [{
          id: 'round-a',
          index: 1,
          parentRoundId: null,
          userMessageId: 'user-a',
          prompt: '画一张图',
          inputImageIds: [],
          outputTaskIds: ['task-a'],
          responseOutput: [
            { type: 'image_generation_call', id: 'image-call-a', result: 'legacy-base64-a' },
            { type: 'image_generation_call', id: 'image-call-b', result: { b64_json: 'legacy-base64-b', base64: 'legacy-base64-c' } },
          ],
          status: 'done',
          error: null,
          createdAt: 1,
          finishedAt: 2,
        }],
      })],
    })

    const serializedMigrated = JSON.stringify(migrated)
    expect(serializedMigrated).not.toContain('legacy-base64')
    expect(serializedMigrated).toContain('image_generation_call')
  })
})

describe('agent conversation creation', () => {
  beforeEach(() => {
    useStore.setState({
      agentConversations: [],
      activeAgentConversationId: null,
      agentSidebarCollapsed: false,
      agentEditingRoundId: null,
    })
  })

  it('refreshes the latest empty conversation instead of creating another one', () => {
    const olderEmpty = agentConversation({ id: 'older-empty', createdAt: 1_000, updatedAt: 1_000 })
    const latestEmpty = agentConversation({ id: 'latest-empty', createdAt: 2_000, updatedAt: 2_000 })
    const now = vi.spyOn(Date, 'now').mockReturnValue(3_000)
    useStore.setState({
      agentConversations: [olderEmpty, latestEmpty],
      activeAgentConversationId: olderEmpty.id,
      agentSidebarCollapsed: false,
      agentEditingRoundId: 'editing-round',
    })

    const id = useStore.getState().createAgentConversation()

    const state = useStore.getState()
    expect(id).toBe(latestEmpty.id)
    expect(state.activeAgentConversationId).toBe(latestEmpty.id)
    expect(state.agentConversations).toHaveLength(2)
    expect(state.agentConversations.find((item) => item.id === latestEmpty.id)).toMatchObject({
      createdAt: 3_000,
      updatedAt: 3_000,
    })
    expect(state.agentConversations.find((item) => item.id === olderEmpty.id)).toEqual(olderEmpty)
    expect(state.agentSidebarCollapsed).toBe(true)
    expect(state.agentEditingRoundId).toBeNull()
    now.mockRestore()
  })

  it('creates a new conversation when the latest conversation has messages', () => {
    const olderEmpty = agentConversation({ id: 'older-empty', createdAt: 1_000, updatedAt: 1_000 })
    const latestUsed = agentConversation({
      id: 'latest-used',
      activeRoundId: 'round-a',
      createdAt: 2_000,
      updatedAt: 2_000,
      rounds: [{
        id: 'round-a',
        index: 1,
        parentRoundId: null,
        userMessageId: 'message-a',
        prompt: 'prompt',
        inputImageIds: [],
        outputTaskIds: [],
        status: 'done',
        error: null,
        createdAt: 2_000,
        finishedAt: 2_000,
      }],
      messages: [{ id: 'message-a', role: 'user', content: 'prompt', roundId: 'round-a', createdAt: 2_000 }],
    })
    const now = vi.spyOn(Date, 'now').mockReturnValue(3_000)
    useStore.setState({ agentConversations: [olderEmpty, latestUsed], activeAgentConversationId: latestUsed.id })

    const id = useStore.getState().createAgentConversation()

    const state = useStore.getState()
    expect(id).not.toBe(olderEmpty.id)
    expect(id).not.toBe(latestUsed.id)
    expect(state.agentConversations).toHaveLength(3)
    expect(state.agentConversations[state.agentConversations.length - 1]).toMatchObject({ id, createdAt: 3_000, updatedAt: 3_000, messages: [], rounds: [] })
    expect(state.activeAgentConversationId).toBe(id)
    now.mockRestore()
  })
})

describe('agent round deletion', () => {
  it('renumbers later rounds and remaps image mentions after deleting a middle round', () => {
    const conversation = agentConversation({
      activeRoundId: 'round-3',
      rounds: [
        {
          id: 'round-1',
          index: 1,
          parentRoundId: null,
          userMessageId: 'user-1',
          assistantMessageId: 'assistant-1',
          prompt: '第一轮',
          inputImageIds: [],
          outputTaskIds: ['task-1'],
          status: 'done',
          error: null,
          createdAt: 1,
          finishedAt: 2,
        },
        {
          id: 'round-2',
          index: 2,
          parentRoundId: 'round-1',
          userMessageId: 'user-2',
          assistantMessageId: 'assistant-2',
          prompt: '第二轮',
          inputImageIds: [],
          outputTaskIds: ['task-2'],
          status: 'done',
          error: null,
          createdAt: 3,
          finishedAt: 4,
        },
        {
          id: 'round-3',
          index: 3,
          parentRoundId: 'round-2',
          userMessageId: 'user-3',
          assistantMessageId: 'assistant-3',
          prompt: '第三轮',
          inputImageIds: [],
          outputTaskIds: ['task-3'],
          status: 'done',
          error: null,
          createdAt: 5,
          finishedAt: 6,
        },
      ],
      messages: [
        { id: 'user-1', role: 'user', content: '第一轮', roundId: 'round-1', createdAt: 1 },
        { id: 'assistant-1', role: 'assistant', content: '完成', roundId: 'round-1', createdAt: 2 },
        { id: 'user-2', role: 'user', content: '第二轮', roundId: 'round-2', createdAt: 3 },
        { id: 'assistant-2', role: 'assistant', content: '完成', roundId: 'round-2', createdAt: 4 },
        { id: 'user-3', role: 'user', content: '参考 @第1轮图1、@第2轮图1、@第3轮图1', roundId: 'round-3', createdAt: 5 },
        { id: 'assistant-3', role: 'assistant', content: '完成', roundId: 'round-3', createdAt: 6 },
      ],
    })

    const deleted = deleteAgentRoundFromConversation(conversation, 'round-2', 10)

    expect(deleted.rounds.map((round) => ({ id: round.id, index: round.index, parentRoundId: round.parentRoundId }))).toEqual([
      { id: 'round-1', index: 1, parentRoundId: null },
      { id: 'round-3', index: 2, parentRoundId: 'round-1' },
    ])
    expect(deleted.messages.map((message) => message.id)).toEqual(['user-1', 'assistant-1', 'user-3', 'assistant-3'])
    expect(deleted.messages.find((message) => message.id === 'user-3')?.content).toBe('参考 @第1轮图1、@已删除轮次图1、@第2轮图1')
    expect(deleted.activeRoundId).toBe('round-3')
    expect(deleted.updatedAt).toBe(10)
  })

  it('can remap draft mentions using the old and new active paths after deletion', () => {
    const conversation = agentConversation({
      activeRoundId: 'round-3',
      rounds: [
        {
          id: 'round-1',
          index: 1,
          parentRoundId: null,
          userMessageId: 'user-1',
          prompt: '第一轮',
          inputImageIds: [],
          outputTaskIds: ['task-1'],
          status: 'done',
          error: null,
          createdAt: 1,
          finishedAt: 2,
        },
        {
          id: 'round-2',
          index: 2,
          parentRoundId: 'round-1',
          userMessageId: 'user-2',
          prompt: '第二轮',
          inputImageIds: [],
          outputTaskIds: ['task-2'],
          status: 'done',
          error: null,
          createdAt: 3,
          finishedAt: 4,
        },
        {
          id: 'round-3',
          index: 3,
          parentRoundId: 'round-2',
          userMessageId: 'user-3',
          prompt: '第三轮',
          inputImageIds: [],
          outputTaskIds: ['task-3'],
          status: 'done',
          error: null,
          createdAt: 5,
          finishedAt: 6,
        },
      ],
      messages: [],
    })
    const oldPath = getActiveAgentRounds(conversation)
    const deleted = deleteAgentRoundFromConversation(conversation, 'round-2', 10)
    const newPath = getActiveAgentRounds(deleted)

    expect(remapAgentRoundMentionsForPathChange('继续参考 @第1轮图1、@第2轮图1、@第3轮图1', oldPath, newPath))
      .toBe('继续参考 @第1轮图1、@已删除轮次图1、@第2轮图1')
  })
})

describe('data import', () => {
  beforeEach(async () => {
    useStore.setState({
      tasks: [],
      agentConversations: [],
      activeAgentConversationId: null,
      showToast: vi.fn(),
    })
    await clearAgentConversations()
  })

  it('skips empty agent conversations when importing task data', async () => {
    const usedConversation = agentConversation({
      id: 'used-conversation',
      activeRoundId: 'round-a',
      rounds: [{
        id: 'round-a',
        index: 1,
        parentRoundId: null,
        userMessageId: 'message-a',
        prompt: 'prompt',
        inputImageIds: [],
        outputTaskIds: [],
        status: 'done',
        error: null,
        createdAt: 1,
        finishedAt: 2,
      }],
      messages: [{ id: 'message-a', role: 'user', content: 'prompt', roundId: 'round-a', createdAt: 1 }],
    })

    const imported = await importData(importFile({
      version: 3,
      exportedAt: new Date(0).toISOString(),
      tasks: [],
      agentConversations: [
        agentConversation({ id: 'empty-conversation' }),
        usedConversation,
      ],
      imageFiles: {},
    }), { importConfig: false, importTasks: true })

    const state = useStore.getState()
    expect(imported).toBe(true)
    expect(state.agentConversations.map((conversation) => conversation.id)).toEqual(['used-conversation'])
    expect(state.activeAgentConversationId).toBe('used-conversation')
  })

  it('merges imported agent conversations without replacing local conversations', async () => {
    const localConversation = agentConversation({
      id: 'local-conversation',
      title: '本地对话',
      createdAt: 1,
      updatedAt: 1,
    })
    const importedConversation = agentConversation({
      id: 'imported-conversation',
      activeRoundId: 'round-a',
      rounds: [{
        id: 'round-a',
        index: 1,
        parentRoundId: null,
        userMessageId: 'message-a',
        prompt: 'imported prompt',
        inputImageIds: [],
        outputTaskIds: [],
        status: 'done',
        error: null,
        createdAt: 2,
        finishedAt: 3,
      }],
      messages: [{ id: 'message-a', role: 'user', content: 'imported prompt', roundId: 'round-a', createdAt: 2 }],
    })
    useStore.setState({
      agentConversations: [localConversation],
      activeAgentConversationId: localConversation.id,
    })

    const imported = await importData(importFile({
      version: 3,
      exportedAt: new Date(0).toISOString(),
      tasks: [],
      agentConversations: [importedConversation],
      imageFiles: {},
    }), { importConfig: false, importTasks: true })

    const state = useStore.getState()
    expect(imported).toBe(true)
    expect(state.agentConversations.map((conversation) => conversation.id)).toEqual(['local-conversation', 'imported-conversation'])
    expect(state.activeAgentConversationId).toBe('local-conversation')
  })

  it('stores imported legacy agent conversations in IndexedDB without localStorage or image payloads', async () => {
    const importedConversation = agentConversation({
      id: 'legacy-imported-conversation',
      activeRoundId: 'round-a',
      rounds: [{
        id: 'round-a',
        index: 1,
        parentRoundId: null,
        userMessageId: 'message-a',
        prompt: 'imported prompt',
        inputImageIds: [],
        outputTaskIds: ['task-a'],
        responseOutput: [
          { type: 'message', content: [{ type: 'output_text', text: '已生成图片。' }] },
          { type: 'image_generation_call', id: 'image-call-a', result: { base64: 'imported-legacy-base64' } },
        ],
        status: 'done',
        error: null,
        createdAt: 2,
        finishedAt: 3,
      }],
      messages: [{ id: 'message-a', role: 'user', content: 'imported prompt', roundId: 'round-a', createdAt: 2 }],
    })

    const imported = await importData(importFile({
      version: 2,
      exportedAt: new Date(0).toISOString(),
      tasks: [],
      agentConversations: [importedConversation],
      imageFiles: {},
    }), { importConfig: false, importTasks: true })

    const indexedConversations = await getAllAgentConversations()
    const persisted = getPersistedState(useStore.getState())
    const serializedIndexedConversations = JSON.stringify(indexedConversations)
    const serializedPersisted = JSON.stringify(persisted)

    expect(imported).toBe(true)
    expect(indexedConversations.map((conversation) => conversation.id)).toEqual(['legacy-imported-conversation'])
    expect(serializedIndexedConversations).toContain('image_generation_call')
    expect(serializedIndexedConversations).not.toContain('imported-legacy-base64')
    expect('agentConversations' in persisted).toBe(false)
    expect(serializedPersisted).not.toContain('image_generation_call')
    expect(serializedPersisted).not.toContain('imported-legacy-base64')
  })

})

describe('agent draft lifecycle', () => {
  const responsesProfile = createDefaultOpenAIProfile({ id: 'openai-responses', apiKey: 'openai-key', apiMode: 'responses' })
  const draftState = {
    prompt: `参考 ${getSelectedImageMentionLabel(0)} 生成`,
    inputImages: [imageA],
    maskDraft: {
      targetImageId: imageA.id,
      maskDataUrl: 'data:image/png;base64,mask',
      updatedAt: 1,
    },
    maskEditorImageId: imageA.id,
    agentEditingRoundId: 'round-a',
  }

  beforeEach(() => {
    useStore.setState({
      settings: normalizeSettings({
        ...DEFAULT_SETTINGS,
        profiles: [responsesProfile],
        activeProfileId: responsesProfile.id,
      }),
      appMode: 'agent',
      agentConversations: [
        agentConversation({ id: 'conversation-a' }),
        agentConversation({ id: 'conversation-b' }),
      ],
      activeAgentConversationId: 'conversation-a',
      galleryInputDraft: null,
      agentInputDrafts: {},
      agentSidebarCollapsed: false,
      agentAssetPanelCollapsed: false,
      ...draftState,
    })
  })

  it('clears visible input but keeps the agent draft when returning to gallery mode', () => {
    useStore.getState().setAppMode('gallery')

    const state = useStore.getState()
    expect(state.appMode).toBe('gallery')
    expect(state.prompt).toBe('')
    expect(state.inputImages).toEqual([])
    expect(state.maskDraft).toBeNull()
    expect(state.maskEditorImageId).toBeNull()
    expect(state.agentEditingRoundId).toBeNull()
    expect(state.agentInputDrafts['conversation-a']).toMatchObject({
      prompt: draftState.prompt,
      inputImages: draftState.inputImages,
      maskDraft: draftState.maskDraft,
      maskEditorImageId: imageA.id,
    })
  })

  it('restores the agent draft when switching back from gallery mode', () => {
    useStore.getState().setAppMode('gallery')
    useStore.getState().setAppMode('agent')

    const state = useStore.getState()
    expect(state.appMode).toBe('agent')
    expect(state.prompt).toBe(draftState.prompt)
    expect(state.inputImages).toEqual(draftState.inputImages)
    expect(state.maskDraft).toEqual(draftState.maskDraft)
    expect(state.maskEditorImageId).toBe(imageA.id)
    expect(state.agentEditingRoundId).toBeNull()
  })

  it('keeps the gallery draft when switching into agent mode and back', () => {
    const galleryPrompt = `画廊 ${getSelectedImageMentionLabel(0)} 草稿`
    useStore.setState({
      appMode: 'gallery',
      prompt: galleryPrompt,
      inputImages: [imageB],
      maskDraft: null,
      maskEditorImageId: null,
      galleryInputDraft: null,
      agentInputDrafts: {
        'conversation-a': {
          prompt: draftState.prompt,
          inputImages: draftState.inputImages,
          maskDraft: draftState.maskDraft,
          maskEditorImageId: imageA.id,
        },
      },
    })

    useStore.getState().setAppMode('agent')

    let state = useStore.getState()
    expect(state.appMode).toBe('agent')
    expect(state.galleryInputDraft).toMatchObject({ prompt: galleryPrompt, inputImages: [imageB] })
    expect(state.prompt).toBe(draftState.prompt)

    useStore.getState().setAppMode('gallery')

    state = useStore.getState()
    expect(state.appMode).toBe('gallery')
    expect(state.prompt).toBe(galleryPrompt)
    expect(state.inputImages).toEqual([imageB])
  })

  it('restores gallery images and mask after switching through agent and video modes', () => {
    const galleryMask = { targetImageId: imageB.id, maskDataUrl: 'data:image/png;base64,gallery-mask', updatedAt: 2 }
    useStore.setState({
      appMode: 'gallery', prompt: 'gallery draft', inputImages: [imageB],
      maskDraft: galleryMask, maskEditorImageId: imageB.id,
      agentInputDrafts: { 'conversation-a': { ...draftState } },
    })
    useStore.getState().setAppMode('agent')
    expect(useStore.getState().prompt).toBe(draftState.prompt)
    useStore.getState().setAppMode('video')
    useStore.getState().setAppMode('gallery')
    const state = useStore.getState()
    expect(state.prompt).toBe('gallery draft')
    expect(state.inputImages).toEqual([imageB])
    expect(state.maskDraft).toEqual(galleryMask)
    expect(state.maskEditorImageId).toBe(imageB.id)
    expect(state.agentInputDrafts['conversation-a'].prompt).toBe(draftState.prompt)
    useStore.getState().setPrompt('gallery edited')
    expect(useStore.getState().galleryInputDraft).toMatchObject({ prompt: 'gallery edited', inputImages: [imageB], maskDraft: galleryMask })
  })

  it('persists the gallery draft while agent mode is active', () => {
    const galleryPrompt = 'gallery draft'
    useStore.setState({
      appMode: 'agent',
      galleryInputDraft: {
        prompt: galleryPrompt,
        inputImages: [imageB],
        maskDraft: null,
        maskEditorImageId: null,
      },
    })

    const persisted = getPersistedState(useStore.getState())

    expect(persisted.prompt).toBe(galleryPrompt)
    expect(persisted.inputImages).toEqual([{ id: imageB.id, dataUrl: '' }])
  })

  it('clears stale mentions in the visible input when switching conversations', () => {
    useStore.getState().setActiveAgentConversationId('conversation-b')

    const state = useStore.getState()
    expect(state.activeAgentConversationId).toBe('conversation-b')
    expect(state.prompt).toBe('')
    expect(state.inputImages).toEqual([])
    expect(state.maskDraft).toBeNull()
    expect(state.maskEditorImageId).toBeNull()
    expect(state.agentEditingRoundId).toBeNull()
    expect(state.agentInputDrafts['conversation-a']?.prompt).toBe(draftState.prompt)
  })

  it('restores the previous conversation draft when switching back', () => {
    useStore.getState().setActiveAgentConversationId('conversation-b')
    useStore.getState().setActiveAgentConversationId('conversation-a')

    const state = useStore.getState()
    expect(state.activeAgentConversationId).toBe('conversation-a')
    expect(state.prompt).toBe(draftState.prompt)
    expect(state.inputImages).toEqual(draftState.inputImages)
    expect(state.maskDraft).toEqual(draftState.maskDraft)
    expect(state.maskEditorImageId).toBe(imageA.id)
    expect(state.agentEditingRoundId).toBeNull()
  })

  it('keeps the current draft when selecting the already active conversation', () => {
    useStore.getState().setActiveAgentConversationId('conversation-a')

    const state = useStore.getState()
    expect(state.prompt).toBe(draftState.prompt)
    expect(state.inputImages).toEqual(draftState.inputImages)
    expect(state.maskDraft).toEqual(draftState.maskDraft)
    expect(state.maskEditorImageId).toBe(imageA.id)
  })

  it('persists agent drafts separately from the gallery input draft', () => {
    const persisted = getPersistedState(useStore.getState())

    expect(persisted).not.toHaveProperty('prompt')
    expect(persisted.agentInputDrafts['conversation-a']).toMatchObject({
      prompt: draftState.prompt,
      inputImages: [{ id: imageA.id, dataUrl: '' }],
      maskDraft: draftState.maskDraft,
      maskEditorImageId: imageA.id,
    })
    expect(persisted.agentInputDrafts['conversation-a']?.updatedAt).toEqual(expect.any(Number))
  })

  it('stops saving Agent drafts independently of Gallery draft preferences', () => {
    useStore.getState().setSettings({ persistInputOnRestart: true, agentPersistInputOnRestart: false })
    expect(getPersistedState(useStore.getState()).agentInputDrafts).toEqual({})
    expect(useStore.getState().prompt).toBe(draftState.prompt)
  })


  it('removes stale agent drafts except the last active conversation', () => {
    const now = 10 * 24 * 60 * 60 * 1000
    const staleUpdatedAt = now - 3 * 24 * 60 * 60 * 1000 - 1
    const recentUpdatedAt = now - 3 * 24 * 60 * 60 * 1000
    const activeDraft = { prompt: 'active', inputImages: [], maskDraft: null, maskEditorImageId: null, updatedAt: staleUpdatedAt }
    const staleDraft = { prompt: 'stale', inputImages: [], maskDraft: null, maskEditorImageId: null, updatedAt: staleUpdatedAt }
    const recentDraft = { prompt: 'recent', inputImages: [], maskDraft: null, maskEditorImageId: null, updatedAt: recentUpdatedAt }

    const cleaned = cleanStaleAgentInputDrafts({
      'conversation-a': activeDraft,
      'conversation-b': staleDraft,
      'conversation-c': recentDraft,
    }, 'conversation-a', now)

    expect(cleaned).toEqual({
      'conversation-a': activeDraft,
      'conversation-c': recentDraft,
    })
  })

})

describe('agent context for removed outputs', () => {
  it('converts SVG references and historical GIFs before sending the Agent context', async () => {
    const svg = 'data:image/svg+xml;base64,svg-reference'
    const gif = 'data:image/gif;base64,gif-history'
    await putImage({ id: 'svg-reference', dataUrl: svg })
    await putImage({ id: 'gpt26-gif-history', dataUrl: gif })
    useStore.setState(state => ({
      inputImages: [{ id: 'svg-reference', dataUrl: svg }],
      tasks: state.tasks.map(item => item.id === 'task-live' ? { ...item, outputImages: ['gpt26-gif-history'] } : item),
    }))
    vi.mocked(toApiInputImageDataUrl).mockImplementation(async value => value === svg || value === gif ? 'data:image/png;base64,converted-reference' : value)
    try {
      await submitAgentMessage()
      await vi.waitFor(() => expect(vi.mocked(callAgentResponsesApi)).toHaveBeenCalled())
      const input = JSON.stringify(vi.mocked(callAgentResponsesApi).mock.calls[0][0].input)
      expect(input).not.toContain('data:image/svg+xml')
      expect(input).not.toContain('data:image/gif')
      expect(input).toContain('converted-reference')
    } finally {
      vi.mocked(toApiInputImageDataUrl).mockImplementation(async value => value)
    }
  })
  beforeEach(() => {
    const profile = createDefaultOpenAIProfile({
      id: 'responses-profile',
      apiKey: 'test-key',
      apiMode: 'responses',
      model: DEFAULT_RESPONSES_MODEL,
    })
    useStore.setState({
      settings: normalizeSettings({
        ...DEFAULT_SETTINGS,
        apiKey: 'test-key',
        apiMode: 'responses',
        model: DEFAULT_RESPONSES_MODEL,
        profiles: [profile],
        activeProfileId: profile.id,
      }),
      prompt: '继续',
      inputImages: [],
      maskDraft: null,
      params: { ...DEFAULT_PARAMS },
      appMode: 'agent',
      tasks: [task({
        id: 'task-live',
        outputImages: ['image-live'],
        sourceMode: 'agent',
        agentRoundId: 'round-a',
        agentToolCallId: 'live-call',
      })],
      agentConversations: [agentConversation({
        id: 'conversation-a',
        activeRoundId: 'round-a',
        rounds: [{
          id: 'round-a',
          index: 1,
          parentRoundId: null,
          userMessageId: 'user-a',
          assistantMessageId: 'assistant-a',
          prompt: '画两张图',
          inputImageIds: [],
          outputTaskIds: ['task-deleted', 'task-live'],
          responseOutput: [
            { type: 'message', content: [{ type: 'output_text', text: '已生成两张图。' }] },
            { type: 'image_generation_call', id: 'deleted-call', result: 'deleted-base64' },
            { type: 'image_generation_call', id: 'live-call', result: 'live-base64' },
          ],
          status: 'done',
          error: null,
          createdAt: 1,
          finishedAt: 2,
        }],
        messages: [
          { id: 'user-a', role: 'user', content: '画两张图', roundId: 'round-a', createdAt: 1 },
          { id: 'assistant-a', role: 'assistant', content: '已生成两张图。', roundId: 'round-a', outputTaskIds: ['task-deleted', 'task-live'], createdAt: 2 },
        ],
      })],
      activeAgentConversationId: 'conversation-a',
      agentEditingRoundId: null,
      showToast: vi.fn(),
    })
    vi.mocked(callAgentResponsesApi).mockClear()
    vi.mocked(callAgentResponsesApi).mockResolvedValue({
      text: 'ok',
      images: [],
      outputItems: [{ type: 'message', content: [{ type: 'output_text', text: 'ok' }] }],
      responseId: 'response-b',
    })
  })

  it('does not send removed image_generation results back to the model', async () => {
    await putImage({ id: 'image-live', dataUrl: 'data:image/png;base64,live-base64' })
    await submitAgentMessage()
    await new Promise((resolve) => setTimeout(resolve, 0))

    const input = vi.mocked(callAgentResponsesApi).mock.calls[0][0].input
    const serializedInput = JSON.stringify(input)
    expect(serializedInput).not.toContain('deleted-base64')
    expect(serializedInput).toContain('live-base64')
    expect(serializedInput).not.toContain('deleted-call')
    expect(serializedInput).not.toContain('live-call')
    expect(serializedInput).not.toContain('image_generation_call')
    expect(serializedInput).toContain('removed_ref')
    expect(serializedInput).toContain('round-1-image-1')
    expect(serializedInput).toContain('round-1-image-2')
    expect(serializedInput).toContain('input_image')
  })

  it('restores stripped image_generation results from task payloads when building context', async () => {
    await putImage({ id: 'image-live', dataUrl: 'data:image/png;base64,live-base64' })
    const rawResponsePayload = JSON.stringify({
      output: [
        { type: 'message', content: [{ type: 'output_text', text: '已生成两张图。' }] },
        { type: 'image_generation_call', id: 'deleted-call', result: 'deleted-base64' },
        { type: 'image_generation_call', id: 'live-call', result: 'live-base64' },
      ],
    }, null, 2)
    useStore.setState((state) => ({
      tasks: [task({
        id: 'task-live',
        outputImages: ['image-live'],
        rawResponsePayload,
        sourceMode: 'agent',
        agentRoundId: 'round-a',
        agentToolCallId: 'live-call',
      })],
      agentConversations: state.agentConversations.map((conversation) => ({
        ...conversation,
        rounds: conversation.rounds.map((round) => round.id === 'round-a'
          ? {
              ...round,
              responseOutput: [
                { type: 'message', content: [{ type: 'output_text', text: '已生成两张图。' }] },
                { type: 'image_generation_call', id: 'deleted-call' },
                { type: 'image_generation_call', id: 'live-call' },
              ],
            }
          : round,
        ),
      })),
    }))

    await submitAgentMessage()
    await new Promise((resolve) => setTimeout(resolve, 0))

    const input = vi.mocked(callAgentResponsesApi).mock.calls[0][0].input
    const serializedInput = JSON.stringify(input)
    expect(serializedInput).toContain('live-base64')
    expect(serializedInput).toContain('input_image')
    expect(serializedInput).not.toContain('deleted-base64')
    expect(serializedInput).not.toContain('live-call')
    expect(serializedInput).not.toContain('image_generation_call')
  })

  it('hydrates stripped task payload image results from stored images when building context', async () => {
    await putImage({ id: 'image-hydrate', dataUrl: 'data:image/png;base64,hydrated-live-base64' })
    const rawResponsePayload = JSON.stringify({
      output: [{ type: 'image_generation_call' }],
    }, null, 2)
    useStore.setState((state) => ({
      tasks: [task({
        id: 'task-live',
        outputImages: ['image-hydrate'],
        rawResponsePayload,
        sourceMode: 'agent',
        agentRoundId: 'round-a',
      })],
      agentConversations: state.agentConversations.map((conversation) => ({
        ...conversation,
        rounds: conversation.rounds.map((round) => round.id === 'round-a'
          ? {
              ...round,
              outputTaskIds: ['task-live'],
              responseOutput: [{ type: 'image_generation_call' }],
            }
          : round,
        ),
      })),
    }))

    await submitAgentMessage()
    await new Promise((resolve) => setTimeout(resolve, 0))

    const input = vi.mocked(callAgentResponsesApi).mock.calls[0][0].input
    const serializedInput = JSON.stringify(input)
    expect(serializedInput).toContain('hydrated-live-base64')
  })

  it('restores stripped image results even when legacy tasks lack tool call ids', async () => {
    await putImage({ id: 'image-legacy', dataUrl: 'data:image/png;base64,legacy-live-base64' })
    const rawResponsePayload = JSON.stringify({
      output: [
        { type: 'message', content: [{ type: 'output_text', text: '已生成图片。' }] },
        { type: 'image_generation_call', result: { base64: 'legacy-live-base64' } },
      ],
    }, null, 2)
    useStore.setState((state) => ({
      tasks: [task({
        id: 'legacy-task-live',
        outputImages: ['image-legacy'],
        rawResponsePayload,
        sourceMode: 'agent',
        agentRoundId: 'round-a',
        agentToolCallId: undefined,
      })],
      agentConversations: state.agentConversations.map((conversation) => ({
        ...conversation,
        rounds: conversation.rounds.map((round) => round.id === 'round-a'
          ? {
              ...round,
              outputTaskIds: ['legacy-task-live'],
              responseOutput: [
                { type: 'message', content: [{ type: 'output_text', text: '已生成图片。' }] },
                { type: 'image_generation_call' },
              ],
            }
          : round,
        ),
      })),
    }))

    await submitAgentMessage()
    await new Promise((resolve) => setTimeout(resolve, 0))

    const input = vi.mocked(callAgentResponsesApi).mock.calls[0][0].input
    const serializedInput = JSON.stringify(input)
    expect(serializedInput).toContain('legacy-live-base64')
    expect(serializedInput).toContain('input_image')
    expect(serializedInput).not.toContain('image_generation_call')
    expect(serializedInput.match(/已生成图片。/g)).toHaveLength(1)
  })

  it('restores all stripped batch image results after restart', async () => {
    await putImage({ id: 'image-batch-1', dataUrl: 'data:image/png;base64,batch-base64-1' })
    await putImage({ id: 'image-batch-2', dataUrl: 'data:image/png;base64,batch-base64-2' })
    const batchOnePayload = JSON.stringify({
      output: [{ type: 'image_generation_call', id: 'batch-call-1', result: 'batch-base64-1' }],
    }, null, 2)
    const batchTwoPayload = JSON.stringify({
      output: [{ type: 'image_generation_call', id: 'batch-call-2', result: 'batch-base64-2' }],
    }, null, 2)
    useStore.setState((state) => ({
      tasks: [
        task({
          id: 'task-batch-1',
          outputImages: ['image-batch-1'],
          rawResponsePayload: batchOnePayload,
          sourceMode: 'agent',
          agentRoundId: 'round-a',
          agentToolCallId: 'batch-call-1',
          agentBatchCallId: 'batch-fc-1',
        }),
        task({
          id: 'task-batch-2',
          outputImages: ['image-batch-2'],
          rawResponsePayload: batchTwoPayload,
          sourceMode: 'agent',
          agentRoundId: 'round-a',
          agentToolCallId: 'batch-call-2',
          agentBatchCallId: 'batch-fc-1',
        }),
      ],
      agentConversations: state.agentConversations.map((conversation) => ({
        ...conversation,
        rounds: conversation.rounds.map((round) => round.id === 'round-a'
          ? {
              ...round,
              outputTaskIds: ['task-batch-1', 'task-batch-2'],
              responseOutput: [
                { type: 'function_call', name: 'generate_image_batch', call_id: 'batch-fc-1', arguments: '{}' },
                { type: 'function_call_output', call_id: 'batch-fc-1', output: '{"images":[{"id":"1","status":"done"},{"id":"2","status":"done"}]}' },
                { type: 'image_generation_call' },
                { type: 'image_generation_call' },
              ],
            }
          : round,
        ),
      })),
    }))

    await submitAgentMessage()
    await new Promise((resolve) => setTimeout(resolve, 0))

    const input = vi.mocked(callAgentResponsesApi).mock.calls[0][0].input
    const serializedInput = JSON.stringify(input)
    expect(serializedInput).toContain('batch-base64-1')
    expect(serializedInput).toContain('batch-base64-2')
    expect(serializedInput).toContain('input_image')
    expect(serializedInput).not.toContain('batch-call-1')
    expect(serializedInput).not.toContain('batch-call-2')
    expect(serializedInput).not.toContain('image_generation_call')
  })

  it('scrubs stored agent response payloads when deleting an output task', async () => {
    const rawResponsePayload = JSON.stringify({
      output: [
        { type: 'message', content: [{ type: 'output_text', text: '已生成两张图。' }] },
        { type: 'image_generation_call', id: 'deleted-call', result: 'deleted-base64' },
        { type: 'image_generation_call', id: 'live-call', result: 'live-base64' },
      ],
    }, null, 2)
    const deletedTask = task({
      id: 'task-deleted',
      outputImages: ['image-deleted'],
      rawResponsePayload,
      sourceMode: 'agent',
      agentRoundId: 'round-a',
      agentToolCallId: 'deleted-call',
    })
    const liveTask = task({
      id: 'task-live',
      outputImages: ['image-live'],
      rawResponsePayload,
      sourceMode: 'agent',
      agentRoundId: 'round-a',
      agentToolCallId: 'live-call',
    })
    useStore.setState((state) => ({
      tasks: [deletedTask, liveTask],
      agentConversations: state.agentConversations.map((conversation) => ({
        ...conversation,
        rounds: conversation.rounds.map((round) => round.id === 'round-a'
          ? { ...round, outputTaskIds: ['task-deleted', 'task-live'], responseOutput: JSON.parse(rawResponsePayload).output }
          : round,
        ),
      })),
    }))

    await removeTask(deletedTask)

    const state = useStore.getState()
    const serializedConversations = JSON.stringify(state.agentConversations)
    const remainingTaskPayload = state.tasks.find((item) => item.id === 'task-live')?.rawResponsePayload ?? ''
    expect(serializedConversations).not.toContain('deleted-base64')
    expect(remainingTaskPayload).not.toContain('deleted-base64')
    expect(serializedConversations).toContain('live-base64')
    expect(remainingTaskPayload).toContain('live-base64')
  })

  it('does not corrupt batch task payloads when deleting one of the batch tasks', async () => {
    const batchDeletedPayload = JSON.stringify({
      output: [{ type: 'image_generation_call', id: 'batch-deleted-call', result: 'batch-deleted-base64' }],
    }, null, 2)
    const batchLivePayload = JSON.stringify({
      output: [{ type: 'image_generation_call', id: 'batch-live-call', result: 'batch-live-base64' }],
    }, null, 2)
    const batchDeletedTask = task({
      id: 'batch-task-deleted',
      outputImages: ['batch-img-deleted'],
      rawResponsePayload: batchDeletedPayload,
      sourceMode: 'agent',
      agentRoundId: 'round-a',
      agentToolCallId: 'batch-deleted-call',
      agentBatchCallId: 'batch-fc-1',
    })
    const batchLiveTask = task({
      id: 'batch-task-live',
      outputImages: ['batch-img-live'],
      rawResponsePayload: batchLivePayload,
      sourceMode: 'agent',
      agentRoundId: 'round-a',
      agentToolCallId: 'batch-live-call',
      agentBatchCallId: 'batch-fc-1',
    })
    useStore.setState((state) => ({
      tasks: [batchDeletedTask, batchLiveTask],
      agentConversations: state.agentConversations.map((conversation) => ({
        ...conversation,
        rounds: conversation.rounds.map((round) => round.id === 'round-a'
          ? {
              ...round,
              outputTaskIds: ['batch-task-deleted', 'batch-task-live'],
              responseOutput: [
                { type: 'function_call', name: 'generate_image_batch', call_id: 'batch-fc-1', arguments: '{}' },
                { type: 'function_call_output', call_id: 'batch-fc-1', output: '{"images":[{"id":"1","status":"done"},{"id":"2","status":"done"}]}' },
              ],
            }
          : round,
        ),
      })),
    }))

    await removeTask(batchDeletedTask)

    const state = useStore.getState()
    const liveTaskPayload = state.tasks.find((item) => item.id === 'batch-task-live')?.rawResponsePayload ?? ''
    expect(liveTaskPayload).toContain('batch-live-base64')
    expect(liveTaskPayload).not.toContain('batch-deleted-base64')
    const serializedConversations = JSON.stringify(state.agentConversations)
    expect(serializedConversations).toContain('function_call_output')
    expect(serializedConversations).not.toContain('batch-deleted-base64')
  })
})

describe('agent batch reference resolution', () => {
  const responsesProfile = createDefaultOpenAIProfile({
    id: 'responses-profile',
    apiKey: 'test-key',
    apiMode: 'responses',
    model: DEFAULT_RESPONSES_MODEL,
  })

  beforeEach(async () => {
    await clearImages()
    await putImage(imageA)
    await putImage(imageB)
    vi.mocked(callAgentResponsesApi).mockClear()
    vi.mocked(callBatchImageSingle).mockClear()
    vi.mocked(callImageApi).mockClear()
    useStore.setState({
      settings: normalizeSettings({
        ...DEFAULT_SETTINGS,
        apiKey: 'test-key',
        apiMode: 'responses',
        model: DEFAULT_RESPONSES_MODEL,
        profiles: [responsesProfile],
        activeProfileId: responsesProfile.id,
      }),
      prompt: '继续生成',
      inputImages: [],
      maskDraft: null,
      params: { ...DEFAULT_PARAMS },
      appMode: 'agent',
      tasks: [
        task({ id: 'task-branch-a', outputImages: [imageA.id], sourceMode: 'agent', agentRoundId: 'round-2-a' }),
        task({ id: 'task-branch-b', outputImages: [imageB.id], sourceMode: 'agent', agentRoundId: 'round-2-b' }),
      ],
      agentConversations: [agentConversation({
        id: 'conversation-a',
        activeRoundId: 'round-2-b',
        rounds: [
          {
            id: 'round-1',
            index: 1,
            parentRoundId: null,
            userMessageId: 'user-1',
            assistantMessageId: 'assistant-1',
            prompt: '画基础图',
            inputImageIds: [],
            outputTaskIds: [],
            status: 'done',
            error: null,
            createdAt: 1,
            finishedAt: 2,
          },
          {
            id: 'round-2-a',
            index: 2,
            parentRoundId: 'round-1',
            userMessageId: 'user-2-a',
            assistantMessageId: 'assistant-2-a',
            prompt: '分支 A',
            inputImageIds: [],
            outputTaskIds: ['task-branch-a'],
            status: 'done',
            error: null,
            createdAt: 3,
            finishedAt: 4,
          },
          {
            id: 'round-2-b',
            index: 2,
            parentRoundId: 'round-1',
            userMessageId: 'user-2-b',
            assistantMessageId: 'assistant-2-b',
            prompt: '分支 B',
            inputImageIds: [],
            outputTaskIds: ['task-branch-b'],
            status: 'done',
            error: null,
            createdAt: 5,
            finishedAt: 6,
          },
        ],
        messages: [
          { id: 'user-1', role: 'user', content: '画基础图', roundId: 'round-1', createdAt: 1 },
          { id: 'assistant-1', role: 'assistant', content: '完成', roundId: 'round-1', createdAt: 2 },
          { id: 'user-2-a', role: 'user', content: '分支 A', roundId: 'round-2-a', createdAt: 3 },
          { id: 'assistant-2-a', role: 'assistant', content: '完成', roundId: 'round-2-a', outputTaskIds: ['task-branch-a'], createdAt: 4 },
          { id: 'user-2-b', role: 'user', content: '分支 B', roundId: 'round-2-b', createdAt: 5 },
          { id: 'assistant-2-b', role: 'assistant', content: '完成', roundId: 'round-2-b', outputTaskIds: ['task-branch-b'], createdAt: 6 },
        ],
      })],
      activeAgentConversationId: 'conversation-a',
      agentEditingRoundId: null,
      showToast: vi.fn(),
    })
  })

  it('resolves batch references from the active branch path only', async () => {
    vi.mocked(callAgentResponsesApi)
      .mockResolvedValueOnce({
        text: '',
        images: [],
        outputItems: [{
          type: 'function_call',
          name: 'generate_image_batch',
          call_id: 'batch-call',
          arguments: JSON.stringify({
            images: [{
              id: 'next-image',
              prompt: '参考 <ref id="round-2-image-1" /> 生成',
            }],
          }),
        }],
        responseId: 'response-1',
      })
      .mockResolvedValueOnce({
        text: '完成',
        images: [],
        outputItems: [{ type: 'message', content: [{ type: 'output_text', text: '完成' }] }],
        responseId: 'response-2',
      })

    await submitAgentMessage()

    for (let i = 0; i < 5 && vi.mocked(callImageApi).mock.calls.length === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    expect(callImageApi).toHaveBeenCalled()
    expect(callBatchImageSingle).not.toHaveBeenCalled()
    const batchArgs = vi.mocked(callImageApi).mock.calls[0][0]
    expect(batchArgs.inputImageDataUrls).toEqual([imageB.dataUrl])
    expect(batchArgs.inputImageDataUrls).not.toContain(imageA.dataUrl)
  })

  it('resolves batch references to current round input images', async () => {
    useStore.setState({ inputImages: [imageA] })
    vi.mocked(callAgentResponsesApi)
      .mockResolvedValueOnce({
        text: '',
        images: [],
        outputItems: [{
          type: 'function_call',
          name: 'generate_image_batch',
          call_id: 'batch-call',
          arguments: JSON.stringify({
            images: [{
              id: 'variant-image',
              prompt: '参考 <ref id="round-3-reference-1" /> 生成变体',
            }],
          }),
        }],
        responseId: 'response-1',
      })
      .mockResolvedValueOnce({
        text: '完成',
        images: [],
        outputItems: [{ type: 'message', content: [{ type: 'output_text', text: '完成' }] }],
        responseId: 'response-2',
      })

    await submitAgentMessage()

    for (let i = 0; i < 5 && vi.mocked(callImageApi).mock.calls.length === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    expect(callImageApi).toHaveBeenCalled()
    expect(callBatchImageSingle).not.toHaveBeenCalled()
    const batchArgs = vi.mocked(callImageApi).mock.calls[0][0]
    expect(batchArgs.inputImageDataUrls).toEqual([imageA.dataUrl])
  })
})

describe('agent image model selection', () => {
  const responsesProfile = createDefaultOpenAIProfile({
    id: 'responses-profile',
    apiKey: 'test-key',
    apiMode: 'responses',
    model: DEFAULT_RESPONSES_MODEL,
    streamImages: false,
  })

  beforeEach(() => {
    vi.mocked(callAgentResponsesApi).mockClear()
    vi.mocked(callBatchImageSingle).mockClear()
    vi.mocked(callImageApi).mockClear()
    useStore.setState({
      settings: normalizeSettings({
        ...DEFAULT_SETTINGS,
        apiKey: 'test-key',
        apiMode: 'responses',
        model: DEFAULT_RESPONSES_MODEL,
        agentImageModel: 'gpt-image-2',
        profiles: [responsesProfile],
        activeProfileId: responsesProfile.id,
      }),
      prompt: '生成一张海报',
      inputImages: [],
      maskDraft: null,
      params: { ...DEFAULT_PARAMS },
      appMode: 'agent',
      tasks: [],
      agentConversations: [],
      activeAgentConversationId: null,
      agentEditingRoundId: null,
      toast: null,
      showToast: vi.fn(),
      setConfirmDialog: vi.fn(),
    })
  })

  afterEach(() => {
    vi.mocked(callAgentResponsesApi).mockReset()
    vi.mocked(callBatchImageSingle).mockReset()
    vi.mocked(callImageApi).mockReset()
    vi.mocked(callBatchImageSingle).mockImplementation(async (opts: { batchItemId: string; prompt: string }) => ({
      batchItemId: opts.batchItemId,
      image: { dataUrl: 'data:image/png;base64,batch-output', revisedPrompt: opts.prompt },
      error: null,
    }))
    vi.mocked(callImageApi).mockResolvedValue({
      images: [],
      actualParams: {},
      actualParamsList: [],
      revisedPrompts: [],
    })
  })

  it('keeps Agent text on the fixed model while single-image generation uses agentImageModel', async () => {
    vi.mocked(callAgentResponsesApi)
      .mockImplementationOnce(async (options) => {
        expect(options.profile.model).toBe(AGENT_FIXED_MODEL)
        return {
          text: '',
          images: [],
          outputItems: [{
            type: 'function_call',
            id: 'fc-single',
            call_id: 'call-single',
            name: 'generate_image',
            arguments: JSON.stringify({ id: 'poster', prompt: '一张科技海报' }),
          }],
          responseId: 'response-single-1',
        }
      })
      .mockResolvedValueOnce({
        text: '完成',
        images: [],
        outputItems: [{ type: 'message', content: [{ type: 'output_text', text: '完成' }] }],
        responseId: 'response-single-2',
      })

    vi.mocked(callImageApi).mockResolvedValueOnce({
      images: ['data:image/png;base64,agent-single-output'],
      actualParams: { size: 'auto' },
      actualParamsList: [{ size: 'auto' }],
      revisedPrompts: ['一张科技海报'],
      rawImageUrls: [],
    })

    await submitAgentMessage()
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(callImageApi).toHaveBeenCalled()
    expect(callBatchImageSingle).not.toHaveBeenCalled()
    const imageSettings = vi.mocked(callImageApi).mock.calls[0]?.[0]?.settings
    expect(imageSettings.model).toBe('gpt-image-2')
    expect(imageSettings.apiMode).toBe('images')
  })

  it('passes selected Agent Gemini image size params to image generation', async () => {
    useStore.setState((state) => ({
      settings: normalizeSettings({
        ...state.settings,
        agentImageModel: 'gemini-3-pro-image-preview',
      }),
      params: {
        ...state.params,
        size: getGeminiOutputPixels('9:16', '4K'),
        geminiAspectRatio: '9:16',
        geminiImageSize: '4K',
        geminiOutputPixels: getGeminiOutputPixels('9:16', '4K'),
      },
    }))

    vi.mocked(callAgentResponsesApi)
      .mockImplementationOnce(async (options) => {
        expect(options.profile.model).toBe(AGENT_FIXED_MODEL)
        return {
          text: '',
          images: [],
          outputItems: [{
            type: 'function_call',
            id: 'fc-gemini-4k',
            call_id: 'call-gemini-4k',
            name: 'generate_image',
            arguments: JSON.stringify({ id: 'poster', prompt: '4K 绔栧浘' }),
          }],
          responseId: 'response-gemini-4k-1',
        }
      })
      .mockResolvedValueOnce({
        text: '瀹屾垚',
        images: [],
        outputItems: [{ type: 'message', content: [{ type: 'output_text', text: '瀹屾垚' }] }],
        responseId: 'response-gemini-4k-2',
      })

    vi.mocked(callImageApi).mockResolvedValueOnce({
      images: ['data:image/png;base64,agent-gemini-4k-output'],
      actualParams: { size: getGeminiOutputPixels('9:16', '4K') },
      actualParamsList: [{ size: getGeminiOutputPixels('9:16', '4K') }],
      revisedPrompts: ['4K 绔栧浘'],
      rawImageUrls: [],
    })

    await submitAgentMessage()
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(callImageApi).toHaveBeenCalled()
    const imageParams = vi.mocked(callImageApi).mock.calls[0]?.[0]?.params
    expect(imageParams).toMatchObject({
      size: getGeminiOutputPixels('9:16', '4K'),
      geminiAspectRatio: '9:16',
      geminiImageSize: '4K',
      geminiOutputPixels: getGeminiOutputPixels('9:16', '4K'),
    })
  })

  it('uses agentImageModel for generate_image_batch without calling callBatchImageSingle', async () => {
    useStore.setState((state) => ({
      settings: normalizeSettings({
        ...state.settings,
        agentImageModel: 'gpt-image-2',
      }),
    }))

    vi.mocked(callAgentResponsesApi)
      .mockImplementationOnce(async (options) => {
        expect(options.profile.model).toBe(AGENT_FIXED_MODEL)
        return {
          text: '',
          images: [],
          outputItems: [{
            type: 'function_call',
            call_id: 'batch-call',
            name: 'generate_image_batch',
            arguments: JSON.stringify({
              images: [
                { id: 'poster-a', prompt: '海报 A' },
                { id: 'poster-b', prompt: '海报 B' },
              ],
            }),
          }],
          responseId: 'response-batch-1',
        }
      })
      .mockResolvedValueOnce({
        text: '完成',
        images: [],
        outputItems: [{ type: 'message', content: [{ type: 'output_text', text: '完成' }] }],
        responseId: 'response-batch-2',
      })

    vi.mocked(callImageApi)
      .mockResolvedValueOnce({
        images: ['data:image/png;base64,batch-a'],
        actualParams: { size: 'auto' },
        actualParamsList: [{ size: 'auto' }],
        revisedPrompts: ['海报 A'],
        rawImageUrls: [],
      })
      .mockResolvedValueOnce({
        images: ['data:image/png;base64,batch-b'],
        actualParams: { size: 'auto' },
        actualParamsList: [{ size: 'auto' }],
        revisedPrompts: ['海报 B'],
        rawImageUrls: [],
      })

    await submitAgentMessage()
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(callImageApi).toHaveBeenCalledTimes(2)
    expect(callBatchImageSingle).not.toHaveBeenCalled()
    expect(vi.mocked(callImageApi).mock.calls.every((call) => call[0].settings.model === 'gpt-image-2')).toBe(true)
  })

  it('keeps successful streaming batch images when the Agent continuation request fails', async () => {
    const streamingProfile = createDefaultOpenAIProfile({
      id: 'streaming-responses-profile',
      apiKey: 'test-key',
      apiMode: 'responses',
      model: DEFAULT_RESPONSES_MODEL,
      streamImages: true,
    })
    useStore.setState((state) => ({
      settings: normalizeSettings({
        ...state.settings,
        agentImageModel: 'gemini-3-pro-image-preview',
        profiles: [streamingProfile],
        activeProfileId: streamingProfile.id,
      }),
    }))

    vi.mocked(callAgentResponsesApi)
      .mockResolvedValueOnce({
        text: '',
        images: [],
        outputItems: [{
          type: 'function_call',
          call_id: 'batch-call-streaming',
          name: 'generate_image_batch',
          arguments: JSON.stringify({
            images: [{ id: 'poster-a', prompt: '海报 A' }],
          }),
        }],
        responseId: 'response-batch-streaming-1',
      })
      .mockRejectedValueOnce(new Error('Upstream request failed'))
    vi.mocked(callImageApi).mockResolvedValueOnce({
      images: ['data:image/png;base64,batch-a'],
      actualParams: { size: '1536x864' },
      actualParamsList: [{ size: '1536x864' }],
      revisedPrompts: ['海报 A'],
      rawImageUrls: [],
    })

    await submitAgentMessage()
    for (let i = 0; i < 10 && vi.mocked(callAgentResponsesApi).mock.calls.length < 2; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }

    const state = useStore.getState()
    expect(state.tasks).toHaveLength(1)
    expect(state.tasks[0]).toMatchObject({
      status: 'done',
      apiModel: 'gemini-3-pro-image-preview',
      rawResponsePayload: expect.stringContaining('"imageCount": 1'),
    })
    expect(state.tasks[0].outputImages).toHaveLength(1)

    const conversation = state.agentConversations[0]
    const round = conversation?.rounds[0]
    expect(round?.status).toBe('error')
    expect(round?.outputTaskIds).toContain(state.tasks[0].id)
    const assistantMessage = conversation?.messages.find((message) => message.id === round?.assistantMessageId)
    expect(assistantMessage?.content).toContain('图片已生成，但后续 Agent 回复失败')
    expect(assistantMessage?.content).not.toMatch(/^请求失败：/)
  })

  it('counts continue_generation calls toward the Agent tool limit', async () => {
    useStore.setState((state) => ({
      settings: normalizeSettings({
        ...state.settings,
        agentMaxToolRounds: 2,
      }),
    }))

    vi.mocked(callAgentResponsesApi)
      .mockResolvedValueOnce({
        text: '',
        images: [],
        outputItems: [{
          type: 'function_call',
          call_id: 'continue-call-1',
          name: 'continue_generation',
          arguments: JSON.stringify({ reason: 'keep going' }),
        }],
        responseId: 'response-continue-1',
      })
      .mockResolvedValueOnce({
        text: '',
        images: [],
        outputItems: [{
          type: 'function_call',
          call_id: 'continue-call-2',
          name: 'continue_generation',
          arguments: JSON.stringify({ reason: 'keep going again' }),
        }],
        responseId: 'response-continue-2',
      })
      .mockResolvedValueOnce({
        text: 'should not be requested',
        images: [],
        outputItems: [{ type: 'message', content: [{ type: 'output_text', text: 'should not be requested' }] }],
        responseId: 'response-continue-3',
      })

    await submitAgentMessage()
    for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0))

    expect(callAgentResponsesApi).toHaveBeenCalledTimes(2)
    const conversation = useStore.getState().agentConversations[0]
    expect(conversation.rounds[0]).toMatchObject({
      status: 'done',
      responseId: 'response-continue-2',
    })
    expect(conversation.messages.find((message) => message.role === 'assistant')?.content).not.toContain('should not be requested')
  })
})

describe('agent built-in image tool failure', () => {
  const responsesProfile = createDefaultOpenAIProfile({
    id: 'responses-profile',
    apiKey: 'test-key',
    apiMode: 'responses',
    model: DEFAULT_RESPONSES_MODEL,
    streamImages: true,
  })

  beforeEach(() => {
    vi.mocked(callAgentResponsesApi).mockClear()
    vi.mocked(callBatchImageSingle).mockClear()
    vi.mocked(callImageApi).mockClear()
    useStore.setState({
      settings: normalizeSettings({
        ...DEFAULT_SETTINGS,
        apiKey: 'test-key',
        apiMode: 'responses',
        model: DEFAULT_RESPONSES_MODEL,
        profiles: [responsesProfile],
        activeProfileId: responsesProfile.id,
      }),
      prompt: '做一张图然后继续说明',
      inputImages: [],
      maskDraft: null,
      params: { ...DEFAULT_PARAMS },
      appMode: 'agent',
      tasks: [],
      agentConversations: [],
      activeAgentConversationId: null,
      agentEditingRoundId: null,
      toast: null,
      showToast: vi.fn(),
      setConfirmDialog: vi.fn(),
    })
  })

  afterEach(() => {
    vi.mocked(callAgentResponsesApi).mockReset()
    vi.mocked(callBatchImageSingle).mockReset()
    vi.mocked(callImageApi).mockReset()
    vi.mocked(callBatchImageSingle).mockImplementation(async (opts: { batchItemId: string; prompt: string }) => ({
      batchItemId: opts.batchItemId,
      image: { dataUrl: 'data:image/png;base64,batch-output', revisedPrompt: opts.prompt },
      error: null,
    }))
    vi.mocked(callImageApi).mockResolvedValue({
      images: [],
      actualParams: {},
      actualParamsList: [],
      revisedPrompts: [],
    })
  })

  it('marks the streaming agent task as error while preserving partial images and later assistant text', async () => {
    vi.mocked(callAgentResponsesApi).mockImplementationOnce(async (options) => {
      await options.onImageToolStarted?.({ toolCallId: 'image-call-1' })
      await options.onImagePartialImage?.({
        toolCallId: 'image-call-1',
        image: 'data:image/png;base64,partial-image-1',
        partialImageIndex: 0,
      })
      await options.onImageToolFailed?.({
        toolCallId: 'image-call-1',
        error: 'image tool failed hard',
      })
      await options.onTextDelta?.('后续文本还在继续')
      return {
        text: '后续文本还在继续',
        images: [],
        outputItems: [{ type: 'message', content: [{ type: 'output_text', text: '后续文本还在继续' }] }],
        responseId: 'response-failure-1',
      }
    })

    await submitAgentMessage()
    await new Promise((resolve) => setTimeout(resolve, 0))

    const state = useStore.getState()
    const conversation = state.agentConversations[0]
    expect(conversation).toBeDefined()
    const round = conversation?.rounds[0]
    expect(round).toMatchObject({
      status: 'done',
      responseId: 'response-failure-1',
    })
    const assistantMessage = conversation?.messages.find((message) => message.id === round?.assistantMessageId)
    expect(assistantMessage?.content).toContain('后续文本还在继续')

    expect(state.tasks).toHaveLength(1)
    expect(state.tasks[0]).toMatchObject({
      status: 'error',
      error: 'image tool failed hard',
      rawResponsePayload: undefined,
      falRecoverable: false,
      customRecoverable: false,
    })
    expect(state.tasks[0].streamPartialImageIds).toHaveLength(1)
    expect(state.tasks[0].elapsed).toBe(state.tasks[0].finishedAt! - state.tasks[0].createdAt)
  })

  it('marks the streaming agent task as error even when failure arrives before start', async () => {
    vi.mocked(callAgentResponsesApi).mockImplementationOnce(async (options) => {
      await options.onImageToolFailed?.({
        toolCallId: 'image-call-without-start',
        error: 'failed before start',
      })
      await options.onTextDelta?.('assistant kept going after failure')
      return {
        text: 'assistant kept going after failure',
        images: [],
        outputItems: [{ type: 'message', content: [{ type: 'output_text', text: 'assistant kept going after failure' }] }],
        responseId: 'response-failure-without-start',
      }
    })

    await submitAgentMessage()
    await new Promise((resolve) => setTimeout(resolve, 0))

    const state = useStore.getState()
    expect(state.tasks).toHaveLength(1)
    expect(state.tasks[0]).toMatchObject({
      status: 'error',
      error: 'failed before start',
      rawResponsePayload: undefined,
      falRecoverable: false,
      customRecoverable: false,
    })

    const conversation = state.agentConversations[0]
    const assistantMessage = conversation?.messages.find((message) => message.role === 'assistant')
    expect(assistantMessage?.content).toContain('assistant kept going after failure')
  })

  it('marks a batch image task as error with the batch raw payload when no image is returned', async () => {
    vi.mocked(callAgentResponsesApi)
      .mockResolvedValueOnce({
        text: '',
        images: [],
        outputItems: [{
          type: 'function_call',
          name: 'generate_image_batch',
          call_id: 'batch-call-1',
          arguments: JSON.stringify({
            images: [{ id: 'batch-image-1', prompt: 'generate something' }],
          }),
        }],
        responseId: 'response-batch-1',
      })
      .mockResolvedValueOnce({
        text: 'assistant kept going',
        images: [],
        outputItems: [{ type: 'message', content: [{ type: 'output_text', text: 'assistant kept going' }] }],
        responseId: 'response-batch-2',
      })
    vi.mocked(callImageApi).mockResolvedValueOnce({
      images: [],
      actualParams: {},
      actualParamsList: [],
      revisedPrompts: [],
      rawImageUrls: [],
    })

    await submitAgentMessage()
    await new Promise((resolve) => setTimeout(resolve, 0))

    const state = useStore.getState()
    expect(state.tasks).toHaveLength(1)
    expect(state.tasks[0]).toMatchObject({
      status: 'error',
      error: '接口未返回图片数据',
      falRecoverable: false,
      customRecoverable: false,
    })
    expect(state.tasks[0].rawResponsePayload).toContain('"imageCount": 0')
    expect(state.tasks[0].elapsed).toBe(state.tasks[0].finishedAt! - state.tasks[0].createdAt)

    const conversation = state.agentConversations[0]
    const assistantMessage = conversation?.messages.find((message) => message.role === 'assistant')
    expect(assistantMessage?.content).toContain('assistant kept going')
  })

  it('marks a rejected batch image task as error while the assistant continues', async () => {
    vi.mocked(callAgentResponsesApi)
      .mockResolvedValueOnce({
        text: '',
        images: [],
        outputItems: [{
          type: 'function_call',
          name: 'generate_image_batch',
          call_id: 'batch-call-rejected',
          arguments: JSON.stringify({
            images: [{ id: 'batch-image-rejected', prompt: 'generate rejected image' }],
          }),
        }],
        responseId: 'response-batch-rejected-1',
      })
      .mockResolvedValueOnce({
        text: 'assistant still replied',
        images: [],
        outputItems: [{ type: 'message', content: [{ type: 'output_text', text: 'assistant still replied' }] }],
        responseId: 'response-batch-rejected-2',
      })
    vi.mocked(callImageApi).mockRejectedValueOnce(new Error('batch request exploded'))

    await submitAgentMessage()
    await new Promise((resolve) => setTimeout(resolve, 0))

    const state = useStore.getState()
    expect(state.tasks).toHaveLength(1)
    expect(state.tasks[0]).toMatchObject({
      status: 'error',
      error: 'batch request exploded',
      falRecoverable: false,
      customRecoverable: false,
    })
    expect(state.tasks[0].rawResponsePayload).toBeUndefined()

    const conversation = state.agentConversations[0]
    const assistantMessage = conversation?.messages.find((message) => message.role === 'assistant')
    expect(assistantMessage?.content).toContain('assistant still replied')
  })
})

describe('agent assistant regeneration', () => {
  const responsesProfile = createDefaultOpenAIProfile({ id: 'openai-responses', apiKey: 'openai-key', apiMode: 'responses' })

  beforeEach(() => {
    useStore.setState({
      settings: normalizeSettings({
        ...DEFAULT_SETTINGS,
        profiles: [responsesProfile],
        activeProfileId: responsesProfile.id,
        alwaysShowRetryButton: false,
      }),
      params: { ...DEFAULT_PARAMS, n: 4 },
      agentEditingRoundId: 'round-a',
      agentConversations: [
        agentConversation({
          id: 'conversation-a',
          activeRoundId: 'round-a',
          rounds: [{
            id: 'round-a',
            index: 1,
            parentRoundId: null,
            userMessageId: 'user-a',
            assistantMessageId: 'assistant-a',
            prompt: '画一只猫',
            inputImageIds: [imageA.id],
            outputTaskIds: [],
            status: 'done',
            error: null,
            createdAt: 1,
            finishedAt: 2,
          }],
          messages: [
            { id: 'user-a', role: 'user', content: '画一只猫', roundId: 'round-a', inputImageIds: [imageA.id], createdAt: 1 },
            { id: 'assistant-a', role: 'assistant', content: '已完成。', roundId: 'round-a', createdAt: 2 },
          ],
        }),
      ],
      toast: null,
      showToast: vi.fn(),
      setConfirmDialog: vi.fn(),
    })
  })

  it('creates a sibling round from the assistant message regardless of retry setting', async () => {
    await regenerateAgentAssistantMessage('conversation-a', 'round-a')

    const conversation = useStore.getState().agentConversations[0]
    const newRound = conversation.rounds.find((round) => round.id !== 'round-a')
    expect(newRound).toMatchObject({
      index: 1,
      parentRoundId: null,
      prompt: '画一只猫',
      inputImageIds: [imageA.id],
      status: 'running',
      outputTaskIds: [],
    })
    expect(conversation.activeRoundId).toBe(newRound?.id)
    expect(conversation.messages).toContainEqual(expect.objectContaining({
      role: 'user',
      content: '画一只猫',
      roundId: newRound?.id,
      inputImageIds: [imageA.id],
    }))
    expect(useStore.getState().agentEditingRoundId).toBeNull()
  })

  it('overwrites the same round when regenerating an error assistant message', async () => {
    useStore.setState({
      agentConversations: [
        agentConversation({
          id: 'conversation-a',
          activeRoundId: 'round-a',
          rounds: [{
            id: 'round-a',
            index: 1,
            parentRoundId: null,
            userMessageId: 'user-a',
            assistantMessageId: 'assistant-a',
            prompt: '画一只猫',
            inputImageIds: [imageA.id],
            outputTaskIds: ['task-a'],
            status: 'error',
            error: '失败',
            createdAt: 1,
            finishedAt: 2,
          }],
          messages: [
            { id: 'user-a', role: 'user', content: '画一只猫', roundId: 'round-a', inputImageIds: [imageA.id], createdAt: 1 },
            { id: 'assistant-a', role: 'assistant', content: '请求失败：失败', roundId: 'round-a', outputTaskIds: ['task-a'], createdAt: 2 },
          ],
        }),
      ],
    })

    await regenerateAgentAssistantMessage('conversation-a', 'round-a')

    const conversation = useStore.getState().agentConversations[0]
    expect(conversation.rounds).toHaveLength(1)
    expect(conversation.activeRoundId).toBe('round-a')
    expect(conversation.rounds[0]).toMatchObject({
      id: 'round-a',
      status: 'running',
      error: null,
      outputTaskIds: [],
      finishedAt: null,
    })
    expect(conversation.messages.find((message) => message.id === 'assistant-a')).toMatchObject({
      content: '',
      outputTaskIds: [],
    })
  })
})

describe('reused task API profile', () => {
  const openaiProfile = createDefaultOpenAIProfile({ id: 'openai-profile', apiKey: 'openai-key' })
  const falProfile = createDefaultFalProfile({ id: 'fal-profile', name: 'fal 配置', apiKey: 'fal-key' })

  beforeEach(() => {
    useStore.setState({
      settings: normalizeSettings({
        ...DEFAULT_SETTINGS,
        profiles: [openaiProfile, falProfile],
        activeProfileId: openaiProfile.id,
        reuseTaskApiProfileTemporarily: true,
      }),
      prompt: '',
      inputImages: [],
      maskDraft: null,
      params: { ...DEFAULT_PARAMS },
      tasks: [],
      showSettings: false,
      toast: null,
      reusedTaskApiProfileId: null,
      reusedTaskApiProfileName: null,
      reusedTaskApiProfileMissing: false,
      showToast: vi.fn(),
      setConfirmDialog: vi.fn(),
    })
  })

  it('resolves a task API profile by stored profile id', () => {
    const resolved = getTaskApiProfile(useStore.getState().settings, task({ apiProvider: 'fal', apiProfileId: falProfile.id }))

    expect(resolved?.id).toBe(falProfile.id)
  })

  it('does not resolve a task API profile by stored name or model', () => {
    const resolved = getTaskApiProfile(useStore.getState().settings, task({
      apiProvider: 'fal',
      apiProfileName: falProfile.name,
      apiModel: falProfile.model,
    }))

    expect(resolved).toBeNull()
  })

  it('reuses the task API profile temporarily without switching the active profile', async () => {
    await reuseConfig(task({
      apiProvider: 'fal',
      apiProfileId: falProfile.id,
      params: { ...DEFAULT_PARAMS, n: 8, size: 'auto', quality: 'auto' },
    }))

    const state = useStore.getState()
    expect(state.settings.activeProfileId).toBe(openaiProfile.id)
    expect(state.reusedTaskApiProfileId).toBe(falProfile.id)
    expect(state.params).toMatchObject({ n: 4, size: '1360x1024', quality: 'high' })
    expect(state.showToast).toHaveBeenCalledWith('已临时复用该任务的 API 配置「fal 配置」', 'success')
  })

  it('keeps selected image mentions when reusing a task with different current input images', async () => {
    await clearImages()
    await putImage(imageA)
    await putImage(imageB)
    const taskPrompt = `参考 ${getSelectedImageMentionLabel(1)} 生成`

    useStore.setState({
      prompt: `当前 ${getSelectedImageMentionLabel(1)}`,
      inputImages: [
        { id: 'current-x', dataUrl: 'data:image/png;base64,x' },
        { id: 'current-y', dataUrl: 'data:image/png;base64,y' },
      ],
    })

    await reuseConfig(task({
      apiProvider: 'openai',
      apiProfileId: openaiProfile.id,
      prompt: taskPrompt,
      inputImageIds: [imageA.id, imageB.id],
    }))

    const state = useStore.getState()
    expect(state.inputImages.map((img) => img.id)).toEqual([imageA.id, imageB.id])
    expect(state.prompt).toBe(taskPrompt)
  })

  it('clears temporary reuse when switching current settings to the reused API profile', async () => {
    await reuseConfig(task({ apiProvider: 'fal', apiProfileId: falProfile.id }))

    useStore.getState().setSettings({ activeProfileId: falProfile.id })

    const state = useStore.getState()
    expect(state.settings.activeProfileId).toBe(falProfile.id)
    expect(state.reusedTaskApiProfileId).toBeNull()
    expect(state.reusedTaskApiProfileMissing).toBe(false)
  })

  it('normalizes reused params to the current API profile when temporary reuse is disabled', async () => {
    useStore.setState({
      settings: normalizeSettings({
        ...useStore.getState().settings,
        reuseTaskApiProfileTemporarily: false,
      }),
    })

    await reuseConfig(task({
      apiProvider: 'fal',
      apiProfileId: falProfile.id,
      params: { ...DEFAULT_PARAMS, n: 8, size: 'auto', quality: 'auto' },
    }))

    const state = useStore.getState()
    expect(state.settings.activeProfileId).toBe(openaiProfile.id)
    expect(state.reusedTaskApiProfileId).toBeNull()
    expect(state.params).toMatchObject({ n: 8, size: '2048x2048', quality: 'auto' })
  })

  it('asks whether to submit with current API profile when the reused API profile is missing', async () => {
    await reuseConfig(task({ apiProvider: 'fal', apiProfileId: 'missing-profile' }))

    const state = useStore.getState()
    expect(state.tasks).toEqual([])
    expect(state.setConfirmDialog).toHaveBeenCalledWith(expect.objectContaining({
      title: '找不到 API 配置',
      message: '找不到复用任务所使用的 API 配置「未知配置」，要使用当前的 API 配置「默认」提交任务吗？',
      confirmText: '使用当前配置提交',
      cancelText: '放弃提交',
    }))
    expect(state.showSettings).toBe(false)
  })
})
