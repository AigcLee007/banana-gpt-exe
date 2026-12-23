import { beforeEach, describe, expect, it, vi } from 'vitest'
import { unzipSync, strFromU8, strToU8, zipSync } from 'fflate'
import { DEFAULT_PARAMS } from '../types'
import { createDefaultColorAdjustments } from './colorGrading'
import type { TaskRecord, AgentConversation } from '../types'
import type { VideoTaskRecord } from './videoTypes'
import { buildWorkspaceArchive, parseWorkspaceArchive, planWorkspaceCleanup, emptyWorkspaceSnapshot, clearWorkspaceData, importWorkspaceData, getWorkspaceDataCounts, getWorkspaceResourceCounts } from './localWorkspaceData'

const fake = vi.hoisted(() => ({ data: {} as Record<string, { id: string }[]>, imageState: {} as any, videoState: {} as any, assetState: {} as any, failPut: false, failDelete: false, transactions: [] as string[] }))
vi.mock('./db', () => ({ openAppDatabase: async () => ({
  transaction: (names: string[], mode: string) => {
    fake.transactions.push(mode)
    const staged = structuredClone(fake.data)
    let aborted = false
    const tx: any = {
      objectStore: (name: string) => ({
        getAll: () => {
          const request: any = { result: staged[name] ?? [] }
          queueMicrotask(() => request.onsuccess?.())
          return request
        },
        put: (row: { id: string }) => {
          if (fake.failPut) throw new Error('quota failure')
          staged[name] = [...staged[name].filter((item) => item.id !== row.id), row]
        },
        delete: (id: string) => {
          if (fake.failDelete && name === 'images') throw new Error('quota failure')
          staged[name] = staged[name].filter((item) => item.id !== id)
        },
      }),
      abort: () => { aborted = true; queueMicrotask(() => tx.onabort?.()) },
    }
    queueMicrotask(() => queueMicrotask(() => {
      if (!aborted) { if (mode === 'readwrite') fake.data = staged; tx.oncomplete?.() }
    }))
    return tx
  },
}) }))
vi.mock('../store', () => ({ useStore: { getState: () => fake.imageState, setState: (patch: object) => Object.assign(fake.imageState, patch) } }))
vi.mock('../videoStore', () => ({ useVideoStore: { getState: () => fake.videoState, setState: (patch: object) => Object.assign(fake.videoState, patch) } }))
vi.mock('../videoAssetStore', () => ({ useVideoAssetStore: { getState: () => fake.assetState } }))

beforeEach(() => {
  fake.data = emptyWorkspaceSnapshot() as unknown as typeof fake.data
  fake.imageState = { tasks: [], agentConversations: [], inputImages: [], galleryInputDraft: null, agentInputDrafts: {}, agentGeneratingTitleIds: {}, appMode: 'gallery' }
  fake.videoState = { tasks: [], isGenerating: false, uploadingFiles: new Set(), firstFrameId: null, lastFrameId: null, refItems: [], refImageIds: [], refVideoIds: [], refAudioIds: [] }
  fake.assetState = { loading: false, load: async () => {} }
  fake.failPut = false
  fake.failDelete = false
  fake.transactions = []
})

const task = (id: string, image: string, sourceMode: 'gallery' | 'agent' = 'gallery'): TaskRecord => ({
  id, prompt: id, params: { ...DEFAULT_PARAMS }, inputImageIds: [], outputImages: [image],
  status: 'done', error: null, createdAt: 1, finishedAt: 2, elapsed: 1, sourceMode,
})
const conversation = (outputTaskIds: string[]): AgentConversation => ({
  id: 'conversation', title: 'test', createdAt: 1, updatedAt: 2, rounds: [],
  messages: [{ id: 'message', role: 'assistant', content: 'hello', roundId: 'round', outputTaskIds, createdAt: 1 }],
})
const image = (id: string) => ({ id, dataUrl: 'data:image/png;base64,YQ==', source: 'generated' as const })
const assistantHistory = (id: string, sourceImageId: string, activeImageId = sourceImageId) => ({
  id,
  sourceImageId,
  activeImageId,
  instruction: '降低红色偏色',
  explanation: '降低色温并减少红色通道。',
  clarification: null,
  createdAt: 100,
  decidedAt: 200,
  outcome: 'applied' as const,
  changes: [{ path: 'whiteBalance.temperature', before: 6500, after: 6100 }],
  curves: [{ channel: 'red' as const, before: [{ x: 0, y: 0 }, { x: 1, y: 1 }], after: [{ x: 0, y: 0 }, { x: 0.5, y: 0.48 }, { x: 1, y: 1 }] }],
})

describe('scoped local workspace data', () => {
  it('exports only scalar metadata and per-output maps without changing the live records', async () => {
    const data = emptyWorkspaceSnapshot()
    const auth = { headers: { Authorization: 'Bearer SECRET' }, credentialRef: 'SECRET' }
    const prompt = '绘制一把钥匙，刻上 API Key 和 token'
    data.tasks = [{
      ...task('dependency', 'output'), prompt, status: 'error',
      params: { ...DEFAULT_PARAMS, size: auth as never },
      revisedPromptByImage: { output: prompt, credentialRef: 'SECRET' },
      actualParamsByImage: { output: { n: 1 }, apiKey: 'SECRET' as never },
    }]
    const saved = conversation(['dependency'])
    saved.messages[0].content = prompt
    saved.messages[0].createdAt = [auth] as never
    data.agentConversations = [saved]
    data.images = [image('output')]
    const before = structuredClone(data)
    const bytes = await buildWorkspaceArchive(data, ['agent'])
    expect(strFromU8(unzipSync(bytes)['manifest.json'])).not.toContain('SECRET')
    expect(data).toEqual(before)
    const restored = parseWorkspaceArchive(bytes, ['agent'])
    expect(restored.tasks[0]).toMatchObject({ prompt, status: 'error', outputImages: ['output'] })
    expect(restored.tasks[0].revisedPromptByImage).toEqual({ output: prompt })
    expect(restored.tasks[0].actualParamsByImage).toEqual({ output: { n: 1 } })
    expect(restored.agentConversations[0].messages[0].content).toBe(prompt)
  })

  it('drops embedded auth objects on legacy import even under an output ID', () => {
    const row = { ...task('legacy', 'image'), revisedPromptByImage: { image: { apiKey: 'SECRET' } } }
    const archive = zipSync({
      'manifest.json': strToU8(JSON.stringify({ version: 3, tasks: [row], imageFiles: { image: { path: 'image.png' } } })),
      'image.png': strToU8('image'),
    })
    const restored = parseWorkspaceArchive(archive, ['gallery'])
    expect(restored.tasks[0].revisedPromptByImage).toEqual({})
    expect(restored.images[0].id).toBe('image')
  })

  it('round trips a Fast Agent line without an output task and strips credentials from its params',async()=>{
    const data=emptyWorkspaceSnapshot()
    const saved=conversation([])
    saved.messages.unshift({id:'user',role:'user',content:'cup',roundId:'round',createdAt:1})
    saved.rounds=[{id:'round',index:1,userMessageId:'user',assistantMessageId:'message',prompt:'cup',inputImageIds:[],outputTaskIds:[],status:'done',error:null,createdAt:1,finishedAt:2,midjourneyModel:'Midjourney-v8.2-Fast',midjourneyParams:{...DEFAULT_PARAMS,size:'16:9',midjourneyVersion:'8.2',apiKey:'SHOULD-NOT-EXPORT'} as never}]
    data.agentConversations=[saved]
    const restored=parseWorkspaceArchive(await buildWorkspaceArchive(data,['agent']),['agent'])
    expect(restored.agentConversations[0].rounds[0]).toMatchObject({midjourneyModel:'Midjourney-v8.2-Fast',midjourneyParams:{size:'16:9',midjourneyVersion:'8.2'}})
    expect(JSON.stringify(restored)).not.toContain('SHOULD-NOT-EXPORT')
  })
  it.each(['svg', 'gif'])('round trips original %s data and image 2.6 parameters', async (format) => {
    const data = emptyWorkspaceSnapshot()
    const params = { ...DEFAULT_PARAMS, output_format: format, complexity: 'high', frame_count: 12, frame_duration_ms: 400, svgModel: 'gpt-6.1-sol', nanoBanana3ThinkingLevel: 'HIGH' as const, nanoBanana3GoogleSearch: true, nanoBanana3TransparentBackground: true, nanoBanana3LayerDecomposition: true }
    data.tasks = [{ ...task('format-task', 'output'), params, actualParams: params, actualParamsByImage: { output: params } } as TaskRecord]
    const dataUrl = format === 'svg' ? 'data:image/svg+xml;base64,PHN2Zy8+' : 'data:image/gif;base64,R0lGODlh'
    data.images = [{ ...image('output'), dataUrl }]

    const restored = parseWorkspaceArchive(await buildWorkspaceArchive(data, ['gallery']), ['gallery'])

    expect(restored.tasks[0].params).toEqual(params)
    expect(restored.tasks[0].actualParams).toMatchObject(params)
    expect(restored.tasks[0].actualParamsByImage?.output).toMatchObject(params)
    expect(restored.images[0].dataUrl).toBe(dataUrl)
  })

  it('imports SVG legacy archive files with the vector MIME type', () => {
    const archive = zipSync({
      'manifest.json': strToU8(JSON.stringify({ version: 3, tasks: [task('svg-task', 'svg-image')], imageFiles: { 'svg-image': { path: 'images/original.svg' } } })),
      'images/original.svg': strToU8('<svg viewBox="0 0 800 600"/>'),
    })

    expect(parseWorkspaceArchive(archive, ['gallery']).images[0].dataUrl).toBe(`data:image/svg+xml;base64,${btoa('<svg viewBox="0 0 800 600"/>')}`)
  })
  it('preserves Agent output tasks and video image assets when Gallery is cleared', () => {
    const data = emptyWorkspaceSnapshot()
    data.tasks = [task('gallery', 'shared'), task('output', 'agent-output')]
    data.agentConversations = [conversation(['output'])]
    data.images = [image('shared'), image('agent-output'), image('unrelated')]
    data.videoAssets = [{ id: 'asset', storage: 'images', storageId: 'shared' } as never]
    const result = planWorkspaceCleanup(data, ['gallery'])
    expect(result.tasks).toEqual([data.tasks[1]])
    expect(result.images.map((item) => item.id)).toEqual(['shared', 'agent-output', 'unrelated'])
    expect(result.agentConversations).toEqual(data.agentConversations)
    expect(result.videoAssets).toEqual(data.videoAssets)
  })

  it('round trips saved color versions with their source and adjustment recipe', async () => {
    const data = emptyWorkspaceSnapshot()
    data.tasks = [task('gallery', 'source')]
    data.images = [image('source'), { ...image('edited'), source: 'edited' }]
    data.colorEdits = [{
      id: 'edited',
      sourceImageId: 'source',
      parentImageId: 'source',
      adjustments: { ...createDefaultColorAdjustments(), basic: { ...createDefaultColorAdjustments().basic, exposure: 0.75 } },
      createdAt: 123,
    }]

    const restored = parseWorkspaceArchive(await buildWorkspaceArchive(data, ['gallery']), ['gallery'])

    expect(restored.images.map((item) => item.id).sort()).toEqual(['edited', 'source'])
    expect(restored.colorEdits[0]).toMatchObject({
      id: 'edited',
      sourceImageId: 'source',
      parentImageId: 'source',
      adjustments: { basic: { exposure: 0.75 } },
    })
  })

  it('round trips assistant history with a Gallery image lineage and accepts older archives without it', async () => {
    const data = emptyWorkspaceSnapshot()
    data.tasks = [task('gallery', 'edited')]
    data.images = [image('source'), { ...image('edited'), source: 'edited' }]
    data.colorEdits = [{ id: 'edited', sourceImageId: 'source', parentImageId: 'source', adjustments: createDefaultColorAdjustments(), createdAt: 123 }]
    ;(data as unknown as { colorAssistantHistory: unknown[] }).colorAssistantHistory = [assistantHistory('round-1', 'source', 'edited')]

    const archive = await buildWorkspaceArchive(data, ['gallery'])
    const restored = parseWorkspaceArchive(archive, ['gallery']) as typeof data & { colorAssistantHistory: unknown[] }
    expect(restored.colorAssistantHistory).toEqual([assistantHistory('round-1', 'source', 'edited')])

    const oldFiles = unzipSync(archive)
    const oldManifest = JSON.parse(strFromU8(oldFiles['manifest.json']))
    delete oldManifest.colorAssistantHistory
    oldFiles['manifest.json'] = strToU8(JSON.stringify(oldManifest))
    const olderArchive = zipSync(oldFiles)
    expect((parseWorkspaceArchive(olderArchive, ['gallery']) as typeof data & { colorAssistantHistory: unknown[] }).colorAssistantHistory).toEqual([])
  })

  it('keeps assistant history out of Agent-only backups', async () => {
    const data = emptyWorkspaceSnapshot()
    data.tasks = [task('agent-output', 'agent-image', 'agent')]
    data.agentConversations = [conversation(['agent-output'])]
    data.images = [image('agent-image')]
    ;(data as unknown as { colorAssistantHistory: unknown[] }).colorAssistantHistory = [assistantHistory('round-agent', 'agent-image')]

    const files = unzipSync(await buildWorkspaceArchive(data, ['agent']))
    const manifest = JSON.parse(strFromU8(files['manifest.json']))
    expect(manifest).not.toHaveProperty('colorAssistantHistory')
  })

  it('removes assistant history only for source lineages removed by Gallery cleanup', () => {
    const data = emptyWorkspaceSnapshot()
    data.tasks = [task('gallery', 'removed-source')]
    data.images = [image('removed-source'), image('kept-source')]
    ;(data as unknown as { colorAssistantHistory: unknown[] }).colorAssistantHistory = [
      assistantHistory('round-removed', 'removed-source'),
      assistantHistory('round-kept', 'kept-source'),
    ]

    const result = planWorkspaceCleanup(data, ['gallery'], ['kept-source']) as typeof data & { colorAssistantHistory: unknown[] }
    expect(result.colorAssistantHistory.map((record: any) => record.id)).toEqual(['round-kept'])
  })

  it('retains saved color versions and their source when the source task is cleared', () => {
    const data = emptyWorkspaceSnapshot()
    data.tasks = [task('gallery', 'source')]
    data.images = [image('source'), { ...image('edited'), source: 'edited' }]
    data.colorEdits = [{ id: 'edited', sourceImageId: 'source', parentImageId: 'source', adjustments: createDefaultColorAdjustments(), createdAt: 123 }]

    const result = planWorkspaceCleanup(data, ['gallery'])

    expect(result.tasks).toEqual([])
    expect(result.images.map((item) => item.id).sort()).toEqual([])
    expect(result.colorEdits).toEqual([])
  })

  it('rejects backups whose color version points to a missing parent', async () => {
    const data = emptyWorkspaceSnapshot()
    data.tasks = [task('gallery', 'edited')]
    data.images = [image('source'), { ...image('edited'), source: 'edited' }]
    data.colorEdits = [{ id: 'edited', sourceImageId: 'source', parentImageId: 'missing', adjustments: createDefaultColorAdjustments(), createdAt: 123 }]

    await expect(buildWorkspaceArchive(data, ['gallery'])).rejects.toThrow('缺少关联')
  })

  it('clears Agent conversations while retaining Gallery tasks and draft images', () => {
    const data = emptyWorkspaceSnapshot()
    data.tasks = [task('gallery', 'shared'), task('agent', 'shared', 'agent'), task('private', 'private', 'agent')]
    data.images = [image('shared'), image('private'), image('draft'), image('agent-input')]
    data.agentConversations = [conversation(['agent', 'private'])]
    data.agentConversations[0].messages[0].inputImageIds = ['agent-input']
    const result = planWorkspaceCleanup(data, ['agent'], ['draft'])
    expect(result.tasks).toEqual(data.tasks)
    expect(result.agentConversations).toEqual([])
    expect(result.images.map((item) => item.id)).toEqual(['shared', 'private', 'draft'])
  })

  it('round trips Agent dependencies without unrelated Gallery tasks or credentials', async () => {
    const data = emptyWorkspaceSnapshot()
    data.tasks = [{ ...task('dependency', 'output'), apiKey: 'SECRET', rawResponsePayload: 'SECRET', apiProfileId: 'managed-profile' } as TaskRecord]
    data.agentConversations = [conversation(['dependency'])]
    data.images = [image('output'), image('gallery-only')]
    const bytes = await buildWorkspaceArchive(data, ['agent'])
    const manifest = strFromU8(unzipSync(bytes)['manifest.json'])
    expect(manifest).not.toContain('SECRET')
    expect(manifest).not.toContain('managed-profile')
    const imported = parseWorkspaceArchive(bytes, ['agent'])
    expect(imported.tasks).toMatchObject([{ id: 'dependency' }])
    expect(imported.images.map((item) => item.id)).toEqual(['output'])
    expect(imported.agentConversations).toEqual(data.agentConversations)
  })

  it('round trips Video media, posters, category relationships, and image assets without API snapshots', async () => {
    const data = emptyWorkspaceSnapshot()
    data.videoTasks = [{ id: 'video', prompt: 'test', mode: 't2v', model: 'model', params: { duration: 4, resolution: '720p', aspectRatio: '16:9', audio: false, n: 1 }, inputs: { refImageIds: [], refAudioIds: [], refVideoIds: [] }, status: 'done', adapter: 'h3', outputVideoId: 'media', apiProfile: { apiKey: 'SECRET', baseUrl: 'https://secret', profileId: 'key', apiProxy: false }, error: null, createdAt: 1, finishedAt: 2, elapsed: 1 } as VideoTaskRecord]
    data.media = [{ id: 'media', blob: new Blob(['video']), mime: 'video/mp4', size: 5, source: 'generated', uploadedAt: 1 }]
    data.mediaPosters = [{ id: 'media', blob: new Blob(['poster']), width: 2, height: 3 }]
    data.videoAssets = [{ id: 'asset', type: 'image', displayName: 'test', storage: 'images', storageId: 'picture', derivedMediaId: 'media', categoryId: 'category', source: 'gallery', mime: 'image/png', size: 1, createdAt: 1, updatedAt: 1 }]
    data.videoAssetCategories = [{ id: 'category', name: 'test', createdAt: 1, updatedAt: 1 }]
    data.images = [image('picture')]
    const bytes = await buildWorkspaceArchive(data, ['video'])
    expect(strFromU8(unzipSync(bytes)['manifest.json'])).not.toContain('SECRET')
    const restored = parseWorkspaceArchive(bytes, ['video'])
    expect(await restored.media[0].blob.text()).toBe('video')
    expect(await restored.mediaPosters[0].blob.text()).toBe('poster')
    expect(restored.videoAssets).toEqual(data.videoAssets)
    expect(restored.videoAssetCategories).toEqual(data.videoAssetCategories)
    expect(restored.videoTasks[0].apiProfile).toBeUndefined()
    const files = unzipSync(bytes)
    const manifest = JSON.parse(strFromU8(files['manifest.json']))
    manifest.namespaces.video.tasks[0].actual = { width: 2, height: { credentialRef: 'SECRET' } }
    manifest.namespaces.video.media[0].filename = [{ 'x-api-key': 'SECRET' }]
    files['manifest.json'] = strToU8(JSON.stringify(manifest))
    const incoming = parseWorkspaceArchive(zipSync(files), ['video'])
    expect(JSON.stringify(incoming)).not.toContain('SECRET')
    expect(incoming.videoTasks[0].actual).toEqual({ width: 2 })
    expect(incoming.videoTasks[0].outputVideoId).toBe('media')
    expect(restored.tasks).toEqual([])
    manifest.namespaces.video.tasks[0].inputs.firstFrameId = ['media']
    files['manifest.json'] = strToU8(JSON.stringify(manifest))
    expect(() => parseWorkspaceArchive(zipSync(files), ['video'])).toThrow('备份引用格式无效')
  })

  it('validates the complete archive before allowing a partial scope import', async () => {
    const data = emptyWorkspaceSnapshot()
    data.tasks = [task('gallery', 'picture')]
    data.images = [image('picture')]
    const files = unzipSync(await buildWorkspaceArchive(data, ['gallery', 'video']))
    const manifest = JSON.parse(strFromU8(files['manifest.json']))
    manifest.namespaces.video.tasks = [{ id: 'broken' }]
    files['manifest.json'] = strToU8(JSON.stringify(manifest))
    expect(() => parseWorkspaceArchive(zipSync(files), ['gallery'])).toThrow()
  })

  it('rejects archives with missing image payloads and running task restoration', async () => {
    const data = emptyWorkspaceSnapshot()
    data.tasks = [task('gallery', 'picture')]
    data.images = [image('picture')]
    const files = unzipSync(await buildWorkspaceArchive(data, ['gallery']))
    delete files['images/0.json']
    expect(() => parseWorkspaceArchive(zipSync(files), ['gallery'])).toThrow()
    data.tasks[0].status = 'running'
    await expect(buildWorkspaceArchive(data, ['gallery'])).rejects.toThrow(/运行/)
  })

  it('counts actual Gallery records and imports atomically without changing configuration', async () => {
    const data = emptyWorkspaceSnapshot()
    data.tasks = [task('import', 'picture', 'agent')]
    data.images = [image('picture')]
    fake.imageState.settings = { apiKey: 'keep-setting' }
    const bytes = await buildWorkspaceArchive(data, ['gallery'])
    await importWorkspaceData(new File([bytes.slice().buffer], 'backup.zip'), ['gallery'])
    expect(await getWorkspaceDataCounts()).toEqual({ gallery: 1, agent: 0, video: 0 })
    expect(fake.imageState.settings).toEqual({ apiKey: 'keep-setting' })
    expect(fake.imageState.tasks).toMatchObject([{ id: 'import' }])
  })

  it('rejects ID conflicts without writing any namespace', async () => {
    const data = emptyWorkspaceSnapshot()
    data.tasks = [task('conflict', 'new-image')]
    data.images = [image('new-image')]
    fake.data.tasks = [task('conflict', 'old-image')]
    fake.data.images = [image('old-image')]
    const before = structuredClone(fake.data)
    const bytes = await buildWorkspaceArchive(data, ['gallery'])
    await expect(importWorkspaceData(new File([bytes.slice().buffer], 'backup.zip'), ['gallery'])).rejects.toThrow(/冲突/)
    expect(fake.data).toEqual(before)
  })

  it('aborts every cleanup change when a database write fails', async () => {
    fake.data.tasks = [task('gallery', 'picture')]
    fake.data.images = [image('picture')]
    fake.data.agentConversations = [conversation([])]
    fake.failDelete = true
    const before = structuredClone(fake.data)
    await expect(clearWorkspaceData(['gallery'])).rejects.toThrow('quota failure')
    expect(fake.data).toEqual(before)
  })

  it('blocks cleanup during runtime generation and durable running tasks', async () => {
    fake.videoState.isGenerating = true
    await expect(clearWorkspaceData(['gallery'])).rejects.toThrow(/生成/)
    expect(fake.transactions).toEqual([])
    fake.videoState.isGenerating = false
    fake.data.tasks = [{ ...task('running', 'picture'), status: 'running' } as TaskRecord]
    const before = structuredClone(fake.data)
    await expect(clearWorkspaceData(['gallery'])).rejects.toThrow(/运行/)
    expect(fake.data).toEqual(before)
  })

  it('retains media used by a live unselected Video draft', async () => {
    fake.data.tasks = [task('gallery', 'picture')]
    fake.data.images = [image('picture')]
    fake.data.media = [{ id: 'draft-video', blob: new Blob(['keep']) } as never]
    fake.videoState.firstFrameId = 'draft-video'
    await clearWorkspaceData(['gallery'])
    expect(fake.data.media).toHaveLength(1)
    expect(fake.videoState.firstFrameId).toBe('draft-video')
  })

  it('removes selected Gallery drafts while retaining Agent draft image and mask references', async () => {
    fake.imageState.galleryInputDraft = { inputImages: [{ id: 'gallery-draft' }], maskDraft: { targetImageId: 'gallery-draft' } }
    fake.imageState.inputImages = [{ id: 'gallery-draft' }]
    fake.imageState.agentInputDrafts = { conversation: { inputImages: [{ id: 'agent-draft' }], maskDraft: { targetImageId: 'agent-mask' } } }
    fake.data.images = [image('gallery-draft'), image('agent-draft'), image('agent-mask')]
    await clearWorkspaceData(['gallery'])
    expect(fake.data.images.map((item) => item.id)).toEqual(['agent-draft', 'agent-mask'])
    expect(fake.imageState.galleryInputDraft).toBeNull()
    expect(fake.imageState.agentInputDrafts).toHaveProperty('conversation')
  })

  it('reports resources even with no tasks and excludes removed library entries', async () => {
    fake.data.images = [image('picture')]
    fake.data.media = [{ id: 'media' }]
    fake.data.videoAssets = [{ id: 'visible' }, { id: 'hidden', removedAt: 1 } as never]
    expect(await getWorkspaceResourceCounts()).toEqual({ images: 1, media: 1, videoAssets: 1 })
    expect(await getWorkspaceDataCounts()).toEqual({ gallery: 0, agent: 0, video: 0 })
  })

  it('Video-only cleanup preserves Gallery image storage and its inactive input fields', async () => {
    fake.data.images = [image('gallery-asset')]
    fake.data.videoAssets = [{ id: 'asset', storage: 'images', storageId: 'gallery-asset' } as never]
    expect(planWorkspaceCleanup(fake.data as unknown as ReturnType<typeof emptyWorkspaceSnapshot>, ['video']).images).toHaveLength(1)
    fake.imageState.appMode = 'video'
    fake.imageState.prompt = 'Gallery draft prompt'
    fake.imageState.inputImages = [{ id: 'gallery-asset' }]
    fake.videoState.prompt = 'Video draft prompt'
    await clearWorkspaceData(['video'])
    expect(fake.data.images).toHaveLength(1)
    expect(fake.imageState.prompt).toBe('Gallery draft prompt')
    expect(fake.imageState.inputImages).toEqual([{ id: 'gallery-asset' }])
    expect(fake.videoState.prompt).toBe('')
  })

  it('imports old v3 Agent backups with dependencies while ignoring settings and unrelated works', async () => {
    const legacy = {
      version: 3,
      settings: { apiKey: 'OLD-SECRET', profiles: [{ apiKey: 'OLD-SECRET' }] },
      tasks: [task('agent-output', 'picture', 'agent'), task('gallery-only', 'other-picture')],
      agentConversations: [conversation(['agent-output'])],
      imageFiles: {
        picture: { path: 'images/picture.png', source: 'generated', createdAt: 1 },
        'other-picture': { path: 'images/other.png', source: 'generated', createdAt: 2 },
      },
      thumbnailFiles: { picture: { path: 'thumbnails/picture.webp', thumbnailVersion: 2 } },
    }
    const bytes = zipSync({ 'manifest.json': strToU8(JSON.stringify(legacy)), 'images/picture.png': strToU8('image bytes'), 'images/other.png': strToU8('other image'), 'thumbnails/picture.webp': strToU8('thumbnail') })
    fake.imageState.settings = { apiKey: 'KEEP-CURRENT-KEY' }
    await importWorkspaceData(new File([bytes.slice().buffer], 'old-backup.zip'), ['agent'])
    expect(fake.imageState.settings).toEqual({ apiKey: 'KEEP-CURRENT-KEY' })
    expect(fake.data.tasks.map((item) => item.id)).toEqual(['agent-output'])
    expect(fake.data.images.map((item) => item.id)).toEqual(['picture'])
    expect(fake.data.thumbnails.map((item) => item.id)).toEqual(['picture'])
    expect(fake.data.agentConversations).toHaveLength(1)
    expect(JSON.stringify(fake.data)).not.toContain('OLD-SECRET')
  })

  it('rejects incomplete old backups before writes and rejects unsupported legacy Video import', async () => {
    const manifest = { version: 3, tasks: [task('missing', 'picture')], agentConversations: [], imageFiles: { picture: { path: 'images/missing.png' } } }
    const bytes = zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)) })
    await expect(importWorkspaceData(new File([bytes.slice().buffer], 'old-backup.zip'), ['gallery'])).rejects.toThrow(/缺少/)
    expect(fake.transactions).toEqual([])
    expect(() => parseWorkspaceArchive(bytes, ['video'])).toThrow(/旧版.*视频/)
    const configOnly = zipSync({ 'manifest.json': strToU8(JSON.stringify({ version: 3, settings: { apiKey: 'OLD-SECRET' } })) })
    expect(() => parseWorkspaceArchive(configOnly, ['gallery'])).toThrow(/作品数据/)
  })
})
