// 视频工作台状态管理

import type { H3Account, WorkbenchBridge } from './workbench/runtime/contracts'
import { isSiteUrl } from './workbench/runtime/migrateCredentials'
import { isProjectVideoRoute, eligibleH3, h3AuthorizationTarget } from './workbench/runtime/videoAudit'
import { create } from 'zustand'
import { DEFAULT_VIDEO_PREFERENCES, getVideoPersistedDraft, type VideoPreferences } from './lib/workspacePreferences'
import { createLocalId } from './lib/localId'
import { persist } from 'zustand/middleware'
import type { VideoMode, VideoParams } from './lib/videoModels'
import type { VideoTaskRecord, VideoReferenceItem } from './lib/videoTypes'
import {
  workbenchVideoModel,
  DEFAULT_VIDEO_MODEL,
  normalizeVideoParams,
  fallbackVideoMode,
  estimateVideoCredits,
  getVideoModelDefinition,
  isVideoModelUnavailable,
} from './lib/videoModels'
import {
  getMedia,
  getAllVideoTasks,
  getVideoTask,
  replaceH3Key,
  putVideoTask,
  deleteVideoTask,
  deleteMedia,
  uploadMediaFile,
  requestPersistentStorage,
} from './lib/videoDb'
import { submitVideoTask, pollVideoTask, downloadVideoContent, formatVideoTaskError } from './lib/videoApi'
import { getActiveApiProfile } from './lib/apiProfiles'
import { useStore } from './store'
import { groupVideoReferences, serializeVideoPrompt, getFrameReferences, encodeVideoMention, parseVideoPrompt } from './lib/videoPromptMentions'
import { compressReferenceImage } from './lib/referenceImageCompression'

export type WorkbenchVideoDraft = {
  model?: string
  allowPublicUpload?: boolean
  scope: Omit<NonNullable<VideoTaskRecord['workbench']>, 'bound'>
  prompt: string
  params: VideoParams
  firstFrameId: string | null
  lastFrameId: string | null
  references?: VideoReferenceItem[]
  referenceSeconds?: number
  onError: (message: string) => void
}

export interface VideoStoreState {
  preferences: VideoPreferences
  setPreferences: (patch: Partial<VideoPreferences>) => void
  // 当前参数
  mode: VideoMode
  inputMode: 'create' | 'reference'
  model: string
  params: VideoParams
  prompt: string

  // 素材
  firstFrameId: string | null
  lastFrameId: string | null
  refImageIds: string[]
  refVideoIds: string[]
  refAudioIds: string[]
  refItems: VideoReferenceItem[]
  sourceVideoId: string | null

  // 任务列表
  tasks: VideoTaskRecord[]
  selectedTaskIds: Set<string>
  detailTaskId: string | null

  // UI 状态
  isGenerating: boolean
  uploadingFiles: Set<string>

  // Actions
  setMode: (mode: VideoMode) => void
  setInputMode: (mode: 'create' | 'reference') => void
  setModel: (model: string) => void
  setParams: (params: Partial<VideoParams>) => void
  setPrompt: (prompt: string) => void
  setFirstFrame: (id: string | null) => void
  setLastFrame: (id: string | null) => void
  addReference: (item: VideoReferenceItem) => void
  setReferenceItems: (items: VideoReferenceItem[]) => void
  removeReference: (id: string) => void
  setRefImages: (ids: string[]) => void
  addRefImage: (id: string) => void
  removeRefImage: (id: string) => void
  setRefVideos: (ids: string[]) => void
  addRefVideo: (id: string) => void
  removeRefVideo: (id: string) => void
  setRefAudios: (ids: string[]) => void
  addRefAudio: (id: string) => void
  removeRefAudio: (id: string) => void
  setSourceVideo: (id: string | null) => void
  swapFirstLastFrame: () => void

  uploadFile: (file: File) => Promise<string>
  compressReferenceImages: () => Promise<number>
  generateVideo: (account?: H3Account, draft?: WorkbenchVideoDraft) => Promise<void>
  cancelTask: (id: string) => void
  deleteTask: (id: string) => Promise<void>
  toggleFavorite: (id: string) => void
  setTasksFavorite: (ids: string[], favorite: boolean) => Promise<void>
  setSelection: (ids: string[]) => void
  selectTask: (id: string) => void
  deselectTask: (id: string) => void
  toggleSelectTask: (id: string) => void
  clearSelection: () => void
  setDetailTask: (id: string | null) => void
  reuseTaskConfig: (id: string) => void

  loadTasks: () => Promise<void>
  recoverTasks: () => void
}

const videoPollingTimers = new Map<string, ReturnType<typeof setTimeout>>()
const taskGenerations = new Map<string, number>()
const deletedTaskIds = new Set<string>()
const taskWrites = new Map<string, Promise<unknown>>()
const submissionControllers = new Map<string, AbortController>()

function invalidateTask(taskId: string): number {
  submissionControllers.get(taskId)?.abort()
  submissionControllers.delete(taskId)
  const generation = (taskGenerations.get(taskId) ?? 0) + 1
  taskGenerations.set(taskId, generation)
  return generation
}

// Always re-read after an await; stale submit/poll snapshots must not revive a task.
function getActiveTask(taskId: string, generation: number): VideoTaskRecord | undefined {
  if (deletedTaskIds.has(taskId) || (taskGenerations.get(taskId) ?? 0) !== generation) return undefined
  const task = useVideoStore.getState().tasks.find((item) => item.id === taskId)
  return task?.status === 'canceled' ? undefined : task
}

function queueTaskWrite(taskId: string, write: () => Promise<unknown>): Promise<void> {
  const previous = taskWrites.get(taskId) ?? Promise.resolve()
  let queued: Promise<void>
  queued = previous.catch(() => {}).then(write).then(() => {}).finally(() => {
    if (taskWrites.get(taskId) === queued) taskWrites.delete(taskId)
  })
  taskWrites.set(taskId, queued)
  return queued
}

function releaseFinishedKey(task: VideoTaskRecord): VideoTaskRecord {
  if ((!task.apiProfile?.sealedH3 && !task.apiProfile?.needsH3Auth) || task.status === 'queued' || task.status === 'running') return task
  const profile = { ...task.apiProfile }
  delete profile.sealedH3
  delete profile.needsH3Auth
  return { ...task, apiProfile: profile }
}

function unconfirmedH3(task: VideoTaskRecord) {
  const profile = task.apiProfile
  return (task.adapter === 'h3' || isProjectVideoRoute(task)) && task.status === 'queued' && !task.remoteTaskId &&
    task.recoverable !== false && profile?.apiKey === '' && !profile.sealedH3 &&
    profile.profileId !== 'portal-managed' && isSiteUrl(profile.baseUrl)
}

export async function linkH3Task(id: string, remoteId: string, bridge: Pick<WorkbenchBridge, 'reauthorizeH3'>) {
  const original = useVideoStore.getState().tasks.find(item => item.id === id)
  if (!original?.submissionUncertain || !unconfirmedH3(original)) throw Error('TASK_CHANGED')
  const candidate = { ...original, remoteTaskId: remoteId, apiProfile: { ...original.apiProfile!, needsH3Auth: true } }
  const ids = h3AuthorizationTarget(candidate)
  if (!ids) throw Error('BAD_VIDEO_ID')
  const sealedH3 = await bridge.reauthorizeH3(ids)
  const apiProfile = { ...original.apiProfile!, sealedH3 }
  if (!eligibleH3({ ...candidate, apiProfile })) throw Error('CREDENTIAL_UNAVAILABLE')
  await queueTaskWrite(id, async () => {
    const current = useVideoStore.getState().tasks.find(item => item.id === id)
    if (!current?.submissionUncertain || !unconfirmedH3(current) || deletedTaskIds.has(id)) throw Error('TASK_CHANGED')
    await replaceH3Key(original, sealedH3, remoteId)
    useVideoStore.setState(state => ({
      tasks: state.tasks.map(item => item.id === id && unconfirmedH3(item)
        ? { ...item, apiProfile, remoteTaskId: remoteId, submissionUncertain: false, recoverable: true, error: null }
        : item),
    }))
  })
  const linked = useVideoStore.getState().tasks.find(item => item.id === id)
  if (linked?.status === 'queued' && linked.remoteTaskId === remoteId) startPolling(id)
}

export async function encryptVideoTask(id: string, bridge: Pick<WorkbenchBridge, 'sealH3'>) {
  const original = await getVideoTask(id)
  const request = eligibleH3(original)
  if (!original || !request || request.localId !== id) throw Error('TASK_CHANGED')
  if ('sealedH3' in request) return
  const sealedH3 = await bridge.sealH3(request)
  await installH3Key(original, sealedH3)
}

export async function reauthorizeVideoTask(id: string, bridge: Pick<WorkbenchBridge, 'reauthorizeH3'>) {
  const original = await getVideoTask(id)
  const ids = h3AuthorizationTarget(original)
  if (!original || !ids || ids.localId !== id) throw Error('TASK_CHANGED')
  await installH3Key(original, await bridge.reauthorizeH3(ids))
}

async function installH3Key(original: VideoTaskRecord, sealedH3: string) {
  const id = original.id
  const profile = original.apiProfile!
  const updated = { ...profile, apiKey: '', sealedH3 }
  delete updated.needsH3Auth
  if (!sealedH3 || !eligibleH3({ ...original, apiProfile: updated })) throw Error('CREDENTIAL_UNAVAILABLE')
  await queueTaskWrite(id, async () => {
    const current = useVideoStore.getState().tasks.find(item => item.id === id)
    if (deletedTaskIds.has(id) || (current && (
      !(eligibleH3(current) || h3AuthorizationTarget(current)) || current.remoteTaskId !== original.remoteTaskId ||
      current.apiProfile?.profileId !== profile.profileId || current.apiProfile.apiKey !== profile.apiKey ||
      current.apiProfile.sealedH3 !== profile.sealedH3 || current.apiProfile.needsH3Auth !== profile.needsH3Auth
    ))) throw Error('TASK_CHANGED')
    await replaceH3Key(original, sealedH3)
    // A cancellation during the commit is queued behind us. Do not restore status or plaintext.
    useVideoStore.setState(state => ({
      tasks: state.tasks.map(item => item.id !== id || !item.apiProfile ? item : releaseFinishedKey({
        ...item, apiProfile: updated,
      })),
    }))
  })
}

export async function retryH3Save(id: string) {
  const task = useVideoStore.getState().tasks.find(item => item.id === id)
  if (!task?.receiptUnsaved || !task.remoteTaskId || task.adapter !== 'h3') throw Error('TASK_CHANGED')
  await persistLatestTask(id)
  const current = useVideoStore.getState().tasks.find(item => item.id === id)
  if (current?.receiptUnsaved && current.remoteTaskId === task.remoteTaskId) {
    useVideoStore.setState(state => ({
      tasks: state.tasks.map(item => item.id === id ? { ...item, receiptUnsaved: false } : item),
    }))
    if (current.apiProfile?.sealedH3 && !current.apiProfile.needsH3Auth) startPolling(id)
  }
}

function persistLatestTask(taskId: string): Promise<void> {
  return queueTaskWrite(taskId, async () => {
    if (deletedTaskIds.has(taskId)) return
    const task = useVideoStore.getState().tasks.find((item) => item.id === taskId)
    if (task) {
      const stored = { ...task }
      delete stored.receiptUnsaved
      await putVideoTask(stored)
    }
  })
}

async function updateActiveTask(taskId: string, generation: number, patch: Partial<VideoTaskRecord>): Promise<boolean> {
  if (!getActiveTask(taskId, generation)) return false
  useVideoStore.setState((s) => ({
    tasks: s.tasks.map((task) => task.id === taskId ? releaseFinishedKey({ ...task, ...patch }) : task),
  }))
  try {
    await persistLatestTask(taskId)
  } catch (error) {
    // Retry only the local receipt, never the paid request.
    if (!patch.remoteTaskId || !patch.apiProfile?.needsH3Auth || !getActiveTask(taskId, generation)) throw error
    await persistLatestTask(taskId)
  }
  return !!getActiveTask(taskId, generation)
}

export function resolveVideoMode(inputMode: 'create' | 'reference', firstFrameId: string | null, lastFrameId: string | null): VideoMode {
  if (inputMode === 'reference') return 'ref2v'
  if (firstFrameId && lastFrameId) return 'flf2v'
  if (firstFrameId) return 'i2v'
  return 't2v'
}

function referenceLimit(model: string, type: VideoReferenceItem['type']): number {
  const spec = getVideoModelDefinition(model)?.modes.ref2v
  return (type === 'image' ? spec?.maxImages : type === 'video' ? spec?.maxVideos : spec?.maxAudios) ?? 0
}

function supportedReferences(model: string, items: VideoReferenceItem[]): VideoReferenceItem[] {
  const counts = { image: 0, video: 0, audio: 0 }
  return items.filter((item) => ++counts[item.type] <= referenceLimit(model, item.type))
}

export const useVideoStore = create<VideoStoreState>()(persist((set, get) => ({
  // 初始状态
  preferences: { ...DEFAULT_VIDEO_PREFERENCES },
  setPreferences: (patch) => set((state) => ({ preferences: { ...state.preferences, ...patch } })),
  mode: 't2v',
  inputMode: 'create',
  model: DEFAULT_VIDEO_MODEL,
  params: normalizeVideoParams({}, DEFAULT_VIDEO_MODEL, 't2v'),
  prompt: '',

  firstFrameId: null,
  lastFrameId: null,
  refImageIds: [],
  refVideoIds: [],
  refAudioIds: [],
  refItems: [],
  sourceVideoId: null,

  tasks: [],
  selectedTaskIds: new Set(),
  detailTaskId: null,

  isGenerating: false,
  uploadingFiles: new Set(),

  // Actions
  setInputMode: (inputMode) => {
    const { model, firstFrameId, lastFrameId, params, refItems } = get()
    const def = getVideoModelDefinition(model)
    if (inputMode === 'reference' && !def?.modes.ref2v) {
      set({ inputMode: 'create', mode: resolveVideoMode('create', firstFrameId, def?.modes.flf2v ? lastFrameId : null) })
      return
    }
    const nextMode = resolveVideoMode(inputMode, firstFrameId, def?.modes.flf2v ? lastFrameId : null)
    set({ inputMode, mode: nextMode, params: normalizeVideoParams(params, model, nextMode, nextMode === 'ref2v' && refItems.some(item => item.type === 'video')) })
  },

  setMode: (mode) => {
    const { model, params } = get()
    const def = getVideoModelDefinition(model)
    if (def && !def.modes[mode]) {
      const fallbackM = fallbackVideoMode(model, mode)
      set({ mode: fallbackM, inputMode: fallbackM === 'ref2v' ? 'reference' : 'create', params: normalizeVideoParams(params, model, fallbackM) })
      useStore.getState().showToast(`当前模型不支持${mode}模式，已切换到${fallbackM}`, 'info')
      return
    }
    set({ mode, inputMode: mode === 'ref2v' ? 'reference' : 'create', params: normalizeVideoParams(params, model, mode, mode === 'ref2v' && get().refItems.some(item => item.type === 'video')) })
  },

  setModel: (model) => {
    const { mode, params, model: previousModel, refItems } = get()
    const def = getVideoModelDefinition(model)
    const requestedMode = fallbackVideoMode(model, mode)
    const inputMode = requestedMode === 'ref2v' ? 'reference' : 'create'
    const safeInputMode = inputMode === 'reference' && !def?.modes.ref2v ? 'create' : inputMode
    const safeLastFrameId = def?.modes.flf2v ? get().lastFrameId : null
    const newMode = resolveVideoMode(safeInputMode, get().firstFrameId, safeLastFrameId)
    const references = supportedReferences(model, refItems)
    const hasVideo = newMode === 'ref2v' && references.some(item => item.type === 'video')
    const nextParams = def?.fixedQuantity && previousModel !== model
      ? normalizeVideoParams({ duration: def?.duration.default, resolution: def?.defaultResolution ?? def?.resolutions[0], aspectRatio: def?.defaultAspectRatio, n: 1 }, model, newMode, hasVideo)
      : normalizeVideoParams(params, model, newMode, hasVideo)
    set({ model, mode: newMode, inputMode: safeInputMode, lastFrameId: safeLastFrameId, params: nextParams, sourceVideoId: null, ...groupVideoReferences(references) })
  },
  setParams: (partialParams) => {
    const { model, mode, params } = get()
    const merged = { ...params, ...partialParams }
    set({ params: normalizeVideoParams(merged, model, mode, mode === 'ref2v' && get().refItems.some(item => item.type === 'video')) })
  },

  setPrompt: (prompt) => set({ prompt }),

  setFirstFrame: (id) => set((state) => ({
    firstFrameId: id,
    mode: resolveVideoMode(state.inputMode, id, state.lastFrameId),
  })),
  setLastFrame: (id) => set((state) => {
    const lastFrameId = getVideoModelDefinition(state.model)?.modes.flf2v ? id : null
    return { lastFrameId, mode: resolveVideoMode(state.inputMode, state.firstFrameId, lastFrameId) }
  }),

  setReferenceItems: (items) => {
    const model = get().model
    for (const type of ['image', 'video', 'audio'] as const) {
      const limit = referenceLimit(model, type)
      if (items.filter((item) => item.type === type).length > limit) throw new Error(limit ? `该类型素材最多 ${limit} 个` : '当前模型不支持该类型参考素材')
    }
    const state = get()
    set({ ...groupVideoReferences(items), params: normalizeVideoParams(state.params, model, state.mode, state.mode === 'ref2v' && items.some(item => item.type === 'video')) })
  },
  addReference: (item) => {
    const state = get()
    if (state.refItems.some((ref) => ref.id === item.id)) return
    const limit = referenceLimit(state.model, item.type)
    if (!limit) throw new Error('当前模型不支持该类型参考素材')
    if (state.refItems.filter((ref) => ref.type === item.type).length >= limit) throw new Error(`该类型素材最多 ${limit} 个`)
    get().setReferenceItems([...state.refItems, item])
  },
  removeReference: (id) => get().setReferenceItems(get().refItems.filter((item) => item.id !== id)),
  setRefImages: (ids) => get().setReferenceItems([...get().refItems.filter((item) => item.type !== 'image'), ...ids.map((id) => ({ id, type: 'image' as const }))]),
  addRefImage: (id) => get().addReference({ id, type: 'image' }),
  removeRefImage: (id) => get().removeReference(id),

  setRefVideos: (ids) => get().setReferenceItems([...get().refItems.filter((item) => item.type !== 'video'), ...ids.map((id) => ({ id, type: 'video' as const }))]),
  addRefVideo: (id) => get().addReference({ id, type: 'video' }),
  removeRefVideo: (id) => get().removeReference(id),

  setRefAudios: (ids) => get().setReferenceItems([...get().refItems.filter((item) => item.type !== 'audio'), ...ids.map((id) => ({ id, type: 'audio' as const }))]),
  addRefAudio: (id) => get().addReference({ id, type: 'audio' }),
  removeRefAudio: (id) => get().removeReference(id),

  setSourceVideo: (id) => set({ sourceVideoId: id }),

  swapFirstLastFrame: () => {
    if (!getVideoModelDefinition(get().model)?.modes.flf2v) return
    const { firstFrameId, lastFrameId } = get()
    set({ firstFrameId: lastFrameId, lastFrameId: firstFrameId })
  },

  uploadFile: async (file) => {
    const definition = getVideoModelDefinition(get().model)
    const mime = file.type.toLowerCase()
    const isVideo = mime.startsWith('video/')
    const isAudio = mime.startsWith('audio/')
    if (definition?.videoMimeTypes && isVideo && !definition.videoMimeTypes.includes(mime)) throw new Error('参考视频仅支持 MP4 / MOV')
    if (definition?.audioMimeTypes && isAudio && !definition.audioMimeTypes.includes(mime)) throw new Error('参考音频仅支持 MP3 / WAV')
    if (definition?.imageMimeTypes && !definition.imageMimeTypes.includes(mime)) {
      throw new Error('请选择 JPEG、JPG、PNG 或 WEBP 图片')
    }
    const maxBytes = isVideo ? definition?.maxVideoBytes : isAudio ? definition?.maxAudioBytes : definition?.maxImageBytes
    if (maxBytes && file.size > maxBytes) {
      throw new Error(`单个参考${isVideo ? '视频' : isAudio ? '音频' : '图片'}不能超过 ${maxBytes / (1024 * 1024)} MB`)
    }
    const uploadId = createLocalId()
    set((s) => ({ uploadingFiles: new Set(s.uploadingFiles).add(uploadId) }))
    try {
      const id = await uploadMediaFile(file, 'upload')
      return id
    } finally {
      set((s) => {
        const next = new Set(s.uploadingFiles)
        next.delete(uploadId)
        return { uploadingFiles: next }
      })
    }
  },

  compressReferenceImages: async () => {
    const draft = get()
    const definition = getVideoModelDefinition(draft.model)
    const references = draft.inputMode === 'reference' && definition?.modes.ref2v
      ? draft.refItems
      : getFrameReferences(draft.firstFrameId, definition?.modes.flf2v ? draft.lastFrameId : null)
    const ids = new Set(references.filter(item => item.type === 'image').map(item => item.id))
    const replacements = new Map<string, string>()
    const uploadId = createLocalId()
    let applied = false
    set(state => ({ uploadingFiles: new Set(state.uploadingFiles).add(uploadId) }))
    try {
      for (const id of ids) {
        const media = await getMedia(id)
        if (!media) continue
        const file = await compressReferenceImage(media.blob, ids.size)
        if (file && (!definition?.imageMimeTypes || definition.imageMimeTypes.includes(file.type))) {
          replacements.set(id, await uploadMediaFile(file, 'extracted'))
        }
      }
      const current = get()
      if (current.model !== draft.model || current.inputMode !== draft.inputMode || current.refItems !== draft.refItems
        || current.firstFrameId !== draft.firstFrameId || current.lastFrameId !== draft.lastFrameId) {
        throw new Error('参考素材已变化，请重新压缩')
      }
      if (!replacements.size) return 0
      const replaceId = (id: string) => replacements.get(id) ?? id
      set({
        firstFrameId: current.firstFrameId && replaceId(current.firstFrameId),
        lastFrameId: current.lastFrameId && replaceId(current.lastFrameId),
        ...groupVideoReferences(current.refItems.map(item => item.type === 'image' ? { ...item, id: replaceId(item.id) } : item)),
        prompt: parseVideoPrompt(current.prompt).map(part => {
          if (part.kind === 'text') return part.text
          if (part.mention.type !== 'image' || !replacements.has(part.mention.id)) return part.raw
          return encodeVideoMention({ ...part.mention, id: replaceId(part.mention.id) })
        }).join(''),
      })
      applied = true
      return replacements.size
    } finally {
      if (!applied) await Promise.allSettled([...replacements.values()].map(deleteMedia))
      set(state => {
        const uploadingFiles = new Set(state.uploadingFiles)
        uploadingFiles.delete(uploadId)
        return { uploadingFiles }
      })
    }
  },

  generateVideo: async (account, draft) => {
    const notify = (message: string, type: 'info' | 'error' | 'success') => {
      if (!draft) useStore.getState().showToast(message, type)
      else if (type !== 'success') draft.onError(message)
    }
    if (draft && (!account || !draft.scope.owner || !draft.scope.project || !draft.scope.task)) {
      draft.onError('当前任务或连接不可用，未提交。')
      return
    }
    const draftModel = draft?.model ?? DEFAULT_VIDEO_MODEL
    const def = workbenchVideoModel(draftModel)
    if (draft && (!def || (draft.lastFrameId && !def.modes.flf2v) ||
        (def.referenceUpload && (draft.references?.length || draft.firstFrameId) && !draft.allowPublicUpload))) {
      notify('请检查模型、生成模式及临时公开上传授权。', 'error')
      return
    }
    const draftMode = draft?.references ? 'reference' as const : 'create' as const
    if (draft?.references && (!draft.references.length || draft.firstFrameId || draft.lastFrameId ||
        supportedReferences(draftModel, draft.references).length !== draft.references.length)) {
      notify('请检查参考素材数量和生成模式。', 'error')
      return
    }
    const state = draft ? {
      ...get(), model: draftModel, inputMode: draftMode, prompt: draft.prompt,
      params: normalizeVideoParams(draft.params, draftModel, resolveVideoMode(draftMode, draft.firstFrameId, draft.lastFrameId)),
      firstFrameId: draft.firstFrameId, lastFrameId: draft.lastFrameId, ...groupVideoReferences(draft.references ?? []),
    } : get()
    if (isVideoModelUnavailable(state.model)) {
      notify('该视频模型已下线，请选择其他模型', 'info')
      return
    }
    if (state.isGenerating || state.uploadingFiles.size > 0) {
      notify('请等待素材上传完成后再创建', 'info')
      return
    }
    const { inputMode, model, params, prompt, firstFrameId, lastFrameId, refImageIds, refVideoIds, refAudioIds, refItems, sourceVideoId } = state
    const modelDef = getVideoModelDefinition(model)
    const requestCount = modelDef?.fixedQuantity ?? state.params.n
    const effectiveInputMode = modelDef?.modes.ref2v ? inputMode : 'create'
    const effectiveLastFrameId = modelDef?.modes.flf2v ? lastFrameId : null
    const resolvedMode: VideoMode = resolveVideoMode(effectiveInputMode, firstFrameId, effectiveLastFrameId)
    if (!draft) set({ mode: resolvedMode })
    if (!prompt.trim() && !(modelDef?.allowsImageOnly && firstFrameId)) { notify(modelDef?.allowsImageOnly ? '请输入提示词或上传图片' : '请输入提示词', 'error'); return }
    if (modelDef?.modes.flf2v && inputMode === 'create' && lastFrameId && !firstFrameId) {
      notify('已选择结束帧，请同时上传起始帧', 'error')
      return
    }
    if ((resolvedMode === 'i2v' && !firstFrameId) || (resolvedMode === 'flf2v' && (!firstFrameId || !lastFrameId))) { notify('当前模式缺少必要的首帧或尾帧', 'error'); return }
    try {
      const serializedPrompt = serializeVideoPrompt(prompt, effectiveInputMode === 'reference' ? refItems : getFrameReferences(firstFrameId, effectiveLastFrameId))
      const maxPromptChars = getVideoModelDefinition(model)?.maxPromptChars
      if (maxPromptChars && serializedPrompt.length > maxPromptChars) {
        notify(`提示词不能超过 ${maxPromptChars} 字`, 'error')
        return
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : '引用素材不可用', 'error')
      return
    }
    const settings = useStore.getState().settings
    if (account && (!account.accountId || typeof window === 'undefined' || !window.workbench ||
        window.__AAP__?.baseUrl || (!draft && modelDef?.adapter !== 'h3') || settings.activeProfileId === 'portal-managed')) {
      notify('工作台账户不可用，未提交。请重新选择扣费账户。', 'error')
      return
    }
    const profile = account
      ? { id: 'workbench', baseUrl: 'https://vip.aittco.com/v1', apiKey: '', apiProxy: false }
      : getActiveApiProfile(settings)
    if (!account && !profile.apiKey.trim()) {
      notify('请先在设置 → API 配置中填写 API Key', 'error')
      return
    }
    set({ isGenerating: true })
    const profileSnapshot = {
      profileId: profile.id,
      baseUrl: profile.baseUrl,
      apiKey: profile.apiKey.trim(),
      apiProxy: modelDef?.requiresProxy ? true : profile.apiProxy,
    }
    const activeReferences = groupVideoReferences(supportedReferences(model, refItems))
    const normalizedParams = normalizeVideoParams({ ...params, n: 1 }, model, resolvedMode, resolvedMode === 'ref2v' && activeReferences.refVideoIds.length > 0)
    // Drafts may keep both modes' assets, but each request includes ONLY its active mode's inputs.
    const sharedInputs: VideoTaskRecord['inputs'] = effectiveInputMode === 'reference'
      ? {
          ...activeReferences,
        }
      : {
          firstFrameId: firstFrameId || undefined, lastFrameId: effectiveLastFrameId || undefined,
          refImageIds: [], refVideoIds: [], refAudioIds: [], refItems: [],
        }
    const activeImageCount = effectiveInputMode === 'reference'
      ? sharedInputs.refImageIds.length
      : getFrameReferences(firstFrameId, effectiveLastFrameId).length
    let referenceVideoSeconds = 0
    let referenceDurationUnknown = false
    if (draft && (draft.references || (modelDef?.adapter !== 'h3' && firstFrameId))) {
      try {
        for (const item of draft.references ?? getFrameReferences(firstFrameId, effectiveLastFrameId)) {
          const media = await getMedia(item.id)
          if (media?.workbench?.owner !== draft.scope.owner || media.workbench.project !== draft.scope.project ||
              !media.mime.startsWith(`${item.type}/`) || !media.blob.size) throw Error()
          if (item.type === 'video') {
            if (!media.duration || !Number.isFinite(media.duration) || media.duration <= 0) throw Error()
            referenceVideoSeconds += media.duration
          }
        }
        if (referenceVideoSeconds !== (draft.referenceSeconds ?? 0)) throw Error()
      } catch {
        set({ isGenerating: false })
        notify('无法验证项目参考素材或视频时长，未提交。', 'error')
        return
      }
    } else if (modelDef?.referencePricing && sharedInputs.refVideoIds.length) {
      try {
        const videos = await Promise.all(sharedInputs.refVideoIds.map(id => getMedia(id)))
        referenceDurationUnknown = videos.some(video => !(Number.isFinite(video?.duration) && video!.duration! > 0))
        if (!referenceDurationUnknown) referenceVideoSeconds = videos.reduce((sum, video) => sum + video!.duration!, 0)
      } catch {
        referenceDurationUnknown = true
      }
    }
    const estimatedCredits = referenceDurationUnknown ? undefined
      : estimateVideoCredits(model, normalizedParams.duration, normalizedParams.resolution, activeImageCount, referenceVideoSeconds, 1)
    const bridge = typeof window !== 'undefined' && !window.__AAP__?.baseUrl &&
      (!!account || modelDef?.adapter === 'h3') && profile.id !== 'portal-managed' && isSiteUrl(profile.baseUrl)
      ? window.workbench : undefined
    const persistedProfile = bridge ? { ...profileSnapshot, apiKey: '' } : profileSnapshot
    const tasks = Array.from({ length: requestCount }, (_, index): VideoTaskRecord => ({
      ...(draft ? { workbench: { ...draft.scope } } : {}),
      id: createLocalId(), prompt, mode: resolvedMode, model, params: normalizedParams, inputs: sharedInputs, status: 'queued', adapter: modelDef?.adapter ?? 'h3', error: null, createdAt: Date.now() + index, finishedAt: null, elapsed: null, estimatedCredits, apiProfileId: profile.id, apiProfile: persistedProfile,
    }))
    try {
      if (account) {
        const current = await bridge?.h3Account().catch(() => null)
        if (current?.accountId !== account.accountId) {
          notify('工作台连接已变更，未提交。请重新选择扣费账户。', 'error')
          return
        }
      } else if (bridge) {
        try {
          await bridge.protectH3({ localId: tasks[0].id, profileId: profile.id, remoteId: null, apiKey: profileSnapshot.apiKey })
        } catch {
          notify('无法加密视频任务密钥，未提交。请检查系统授权和本站配置。', 'error')
          return
        }
      }
      const submissionFailures: string[] = []
      let paused = 0
      let uncertain = 0
      let unsaved = 0
      await Promise.all(tasks.map((task) => queueTaskWrite(task.id, async () => {
        if (!deletedTaskIds.has(task.id)) await putVideoTask(task)
      })))
      set((s) => ({ tasks: [...tasks.filter((task) => !deletedTaskIds.has(task.id)), ...s.tasks] }))
      if (!draft && get().preferences.clearAfterSubmit) set({ prompt: '', firstFrameId: null, lastFrameId: null, refItems: [], refImageIds: [], refVideoIds: [], refAudioIds: [] })
      await Promise.all(tasks.map(async (task) => {
        const generation = taskGenerations.get(task.id) ?? 0
        if (!getActiveTask(task.id, generation)) return
        const controller = new AbortController()
        submissionControllers.set(task.id, controller)
        try {
          const request = bridge ? { ...task, apiProfile: profileSnapshot } : task
          const { sealedH3: submittedKey, ...result } = account
            ? await submitVideoTask(request, controller.signal, account.accountId)
            : await submitVideoTask(request, controller.signal)
          submissionControllers.delete(task.id)
          if (!getActiveTask(task.id, generation)) return
          if (bridge) {
            // Record the remote ID before waiting for system storage. Never resubmit this job on recovery.
            const pending = { ...persistedProfile, needsH3Auth: true }
            if (!await updateActiveTask(task.id, generation, { ...result, apiProfile: pending })) return
            let sealedH3
            try {
              sealedH3 = account ? submittedKey : await bridge.protectH3({
                localId: task.id, profileId: profile.id, remoteId: result.remoteTaskId, apiKey: profileSnapshot.apiKey,
              })
              if (!sealedH3) throw Error()
            } catch {
              if (getActiveTask(task.id, generation)) paused++
              return
            }
            if (!await updateActiveTask(task.id, generation, { apiProfile: { ...persistedProfile, sealedH3 } })) return
          } else if (!await updateActiveTask(task.id, generation, { ...result, status: result.status || 'queued' })) return
          startPolling(task.id)
        } catch (error) {
          if (!getActiveTask(task.id, generation)) return
          const detail = error instanceof Error ? error.message : String(error)
          if (bridge && detail === 'H3_RESULT_UNKNOWN') {
            uncertain++
            // The original queued row is sufficient for cold recovery if storage is full.
            await updateActiveTask(task.id, generation, { submissionUncertain: true }).catch(() => {})
            return
          }
          if (bridge && getActiveTask(task.id, generation)?.remoteTaskId) {
            unsaved++
            set(state => ({ tasks: state.tasks.map(item => item.id === task.id ? { ...item, receiptUnsaved: true } : item) }))
            return
          }
          const message = formatVideoTaskError(bridge && profileSnapshot.apiKey ? detail.replaceAll(profileSnapshot.apiKey, '***') : detail, undefined, task.model)
          submissionFailures.push(message)
          await updateActiveTask(task.id, generation, { status: 'error', error: message, recoverable: false, finishedAt: Date.now(), elapsed: Date.now() - task.createdAt })
        } finally {
          if (submissionControllers.get(task.id) === controller) submissionControllers.delete(task.id)
        }
      }))
      if (unsaved) {
        notify('视频已提交，本机保存失败。请打开详情记录任务 ID，释放空间后重试保存。', 'error')
      }
      if (uncertain) {
        notify(`${uncertain} 个视频提交结果待确认，请先核对本站记录，避免重复计费。`, 'info')
      }
      if (paused) {
        notify(`${paused} 个视频已提交，需在工作台连接中重新授权，请勿重复提交。`, 'info')
      }
      if (submissionFailures.length) {
        notify(`视频任务提交失败：${submissionFailures[0]}`, 'error')
      } else if (!paused && !uncertain && !unsaved) {
        notify(`已提交 ${tasks.length} 个视频任务`, 'success')
      }
    } catch (error) {
      notify(`任务创建失败：${error instanceof Error ? error.message : String(error)}`, 'error')
    } finally {
      set({ isGenerating: false })
    }
  },

  cancelTask: (id) => {
    stopPolling(id)
    const task = get().tasks.find((t) => t.id === id)
    if (!task || (task.status !== 'queued' && task.status !== 'running')) return
    invalidateTask(id)
    set((s) => ({
      tasks: s.tasks.map((t) => t.id === id ? releaseFinishedKey({ ...t, submissionUncertain: false, receiptUnsaved: false, status: 'canceled', finishedAt: Date.now() }) : t),
    }))
    void persistLatestTask(id).catch(console.error)
  },

  deleteTask: async (id) => {
    stopPolling(id)
    deletedTaskIds.add(id)
    invalidateTask(id)
    set((s) => {
      const selectedTaskIds = new Set(s.selectedTaskIds)
      selectedTaskIds.delete(id)
      return {
        tasks: s.tasks.filter((t) => t.id !== id),
        selectedTaskIds,
        detailTaskId: s.detailTaskId === id ? null : s.detailTaskId,
      }
    })
    // Delete after any already-started put; shared input/output media stays intact.
    await queueTaskWrite(id, () => deleteVideoTask(id))
  },

  toggleFavorite: (id) => {
    const task = get().tasks.find((t) => t.id === id)
    if (task) void get().setTasksFavorite([id], !task.isFavorite).catch(console.error)
  },

  setTasksFavorite: async (ids, favorite) => {
    const taskIds = new Set(ids)
    set((s) => ({
      tasks: s.tasks.map((t) => taskIds.has(t.id) ? { ...t, isFavorite: favorite } : t),
    }))
    await Promise.all([...taskIds].filter((id) => get().tasks.some((t) => t.id === id)).map(persistLatestTask))
  },

  setSelection: (ids) => set({ selectedTaskIds: new Set(ids) }),

  selectTask: (id) => set((s) => ({ selectedTaskIds: new Set(s.selectedTaskIds).add(id) })),
  deselectTask: (id) => {
    set((s) => {
      const next = new Set(s.selectedTaskIds)
      next.delete(id)
      return { selectedTaskIds: next }
    })
  },
  toggleSelectTask: (id) => {
    const { selectedTaskIds } = get()
    if (selectedTaskIds.has(id)) {
      get().deselectTask(id)
    } else {
      get().selectTask(id)
    }
  },
  clearSelection: () => set({ selectedTaskIds: new Set() }),

  setDetailTask: (id) => set({ detailTaskId: id }),

  reuseTaskConfig: (id) => {
    const task = get().tasks.find((t) => t.id === id)
    if (!task) return

    set({
      inputMode: task.mode === 'ref2v' ? 'reference' : 'create',
      mode: task.mode,
      model: task.model,
      params: task.params,
      prompt: task.prompt,
      firstFrameId: task.inputs.firstFrameId || null,
      lastFrameId: task.inputs.lastFrameId || null,
      refImageIds: task.inputs.refImageIds,
      refVideoIds: task.inputs.refVideoIds,
      refAudioIds: task.inputs.refAudioIds,
      refItems: task.inputs.refItems ?? [
        ...task.inputs.refImageIds.map((id) => ({ id, type: 'image' as const })),
        ...task.inputs.refVideoIds.map((id) => ({ id, type: 'video' as const })),
        ...task.inputs.refAudioIds.map((id) => ({ id, type: 'audio' as const })),
      ],
      sourceVideoId: task.inputs.sourceVideoId || null,
    })
    get().setModel(task.model)
  },

  loadTasks: async () => {
    const tasks = await getAllVideoTasks()
    set({ tasks: tasks.filter((task) => !deletedTaskIds.has(task.id)).map((task) =>
      get().tasks.find((current) => current.id === task.id) ??
        (unconfirmedH3(task) ? { ...task, submissionUncertain: true } : task),
    ).sort((a, b) => b.createdAt - a.createdAt) })
  },

  recoverTasks: () => {
    const tasks = get().tasks.filter(task => !task.workbench)
    const canResumeEncrypted = typeof window !== 'undefined' && window.workbench && !window.__AAP__?.baseUrl
    if (!canResumeEncrypted && tasks.some(t => t.apiProfile?.sealedH3 && (t.status === 'queued' || t.status === 'running'))) {
      useStore.getState().showToast('加密视频任务已暂停，请在启用工作台的桌面客户端中恢复。', 'info')
    }
    if (tasks.some(t => t.apiProfile?.needsH3Auth && (t.status === 'queued' || t.status === 'running'))) {
      useStore.getState().showToast('视频任务已暂停，请在工作台连接 → 检查旧版数据中重新授权。', 'info')
    }
    const recoverableTasks = tasks.filter(
      (t) => (t.status === 'queued' || t.status === 'running') && t.remoteTaskId && !t.receiptUnsaved && t.recoverable !== false && t.apiProfile && !t.apiProfile.needsH3Auth && (!t.apiProfile.sealedH3 || canResumeEncrypted),
    )
    for (const task of recoverableTasks) {
      startPolling(task.id)
    }
    if (recoverableTasks.length > 0) {
      useStore.getState().showToast(`正在恢复 ${recoverableTasks.length} 个任务`, 'info')
    }
  },
}), {
  name: 'video-workbench-draft',
  partialize: getVideoPersistedDraft,
}))

// Native and classic views share one in-flight request and timer per job.
const polling = new Set<string>()

export function belongsToProjectVideo(row: VideoTaskRecord, owner: string, project: string) {
  return !!owner && !!project && row.workbench?.owner === owner && row.workbench.project === project &&
    isProjectVideoRoute(row)
}

export function resumeProjectVideo(id: string, owner: string, project: string, immediate = false) {
  const row = useVideoStore.getState().tasks.find(t => t.id === id)
  if (!row || !belongsToProjectVideo(row, owner, project) || row.receiptUnsaved || !eligibleH3(row)) return
  if (row.queryPaused) {
    if (!immediate) return
    useVideoStore.setState(s => ({ tasks: s.tasks.map(t => t === row ? { ...t, queryPaused: false } : t) }))
  }
  if (immediate && videoPollingTimers.has(id)) stopPolling(id)
  if (!polling.has(id)) startPolling(id)
}

export async function pauseProjectVideo(id: string, owner: string, project: string) {
  const row = useVideoStore.getState().tasks.find(t => t.id === id)
  if (!row || !belongsToProjectVideo(row, owner, project) || row.processing || !eligibleH3(row)) return
  stopPolling(id)
  invalidateTask(id)
  useVideoStore.setState(s => ({ tasks: s.tasks.map(t => t === row ? { ...t, queryPaused: true } : t) }))
  await persistLatestTask(id)
}

export async function markProjectVideoBound(id: string, output: string) {
  const row = useVideoStore.getState().tasks.find(t => t.id === id)
  if (!row?.workbench || row.status !== 'done' || row.outputVideoId !== output) throw Error('TASK_CHANGED')
  useVideoStore.setState(s => ({ tasks: s.tasks.map(t => t === row ? { ...t, workbench: { ...row.workbench!, bound: true } } : t) }))
  await persistLatestTask(id)
}

function startPolling(taskId: string) {
  stopPolling(taskId)
  polling.add(taskId)
  const generation = invalidateTask(taskId)

  const poll = async () => {
    videoPollingTimers.delete(taskId)
    const task = getActiveTask(taskId, generation)
    if (!task) return
    if (!task.remoteTaskId || task.status === 'done' || task.status === 'error') {
      stopPolling(taskId)
      return
    }

    try {
      const result = await pollVideoTask(task.remoteTaskId, task)
      if (!getActiveTask(taskId, generation)) return

      if (result.status === 'succeeded') {
        if (!await updateActiveTask(taskId, generation, { status: 'running', processing: true })) return
        // SD 素材接口完成后返回 object 直链，其他适配器继续使用鉴权的 /content。
        const blob = result.videoUrl
          ? await downloadVideoContent(task.remoteTaskId, task, result.videoUrl)
          : await downloadVideoContent(task.remoteTaskId, task)
        if (!getActiveTask(taskId, generation)) return
        const videoMime = blob.type.startsWith('video/') ? blob.type : 'video/mp4'
        const file = new File([blob], videoMime === 'video/webm' ? 'video.webm' : 'video.mp4', { type: videoMime })
        const videoId = task.workbench
          ? await uploadMediaFile(file, 'generated', task.workbench)
          : await uploadMediaFile(file, 'generated')
        if (!getActiveTask(taskId, generation)) {
          // Only this fresh output is unreferenced; never remove existing/shared media.
          await deleteMedia(videoId)
          return
        }

        if (!await updateActiveTask(taskId, generation, {
          status: 'done',
          processing: false,
          progress: 100,
          outputVideoId: videoId,
          posterImageId: videoId,
          finishedAt: Date.now(),
          elapsed: Date.now() - task.createdAt,
        })) return
        stopPolling(taskId)
        useStore.getState().showToast('视频生成完成', 'success')
      } else if (result.status === 'failed') {
        const error = formatVideoTaskError(result.error || '生成失败')
        if (!await updateActiveTask(taskId, generation, {
          status: 'error',
          processing: false,
          error,
          finishedAt: Date.now(),
          elapsed: Date.now() - task.createdAt,
        })) return
        stopPolling(taskId)
        useStore.getState().showToast(`视频生成失败: ${error}`, 'error')
      } else {
        // 更新进度
        if (!await updateActiveTask(taskId, generation, {
          status: result.status === 'queued' ? 'queued' : 'running',
          processing: false,
          progress: result.progress,
        })) return

        // 继续轮询
        const modelInterval = getVideoModelDefinition(task.model)?.pollIntervalSeconds
        const delay = modelInterval ? modelInterval * 1000 : result.status === 'queued' ? 5000 : 10000
        videoPollingTimers.set(taskId, setTimeout(poll, delay))
      }
    } catch (error) {
      const task = getActiveTask(taskId, generation)
      if (!task) return
      const message = formatVideoTaskError(error instanceof Error ? error.message : String(error))
      if (task.apiProfile?.sealedH3 && /401|403|无法读取视频任务凭据/.test(message)) {
        if (!await updateActiveTask(taskId, generation, {
          processing: false, apiProfile: { ...task.apiProfile, needsH3Auth: true },
        })) return
        stopPolling(taskId)
        useStore.getState().showToast('视频续查已暂停，请在工作台连接 → 检查旧版数据中重新授权。', 'error')
        return
      }
      const permanent = /401|403|404|缺少|未知状态|配置|不是视频文件|结果地址无效|已停止下载/.test(message)
      if (permanent) {
        if (!await updateActiveTask(taskId, generation, { status: 'error', processing: false, error: message, finishedAt: Date.now(), elapsed: Date.now() - task.createdAt, recoverable: false })) return
        stopPolling(taskId)
        useStore.getState().showToast(`视频任务失败: ${message}`, 'error')
      } else {
        const retryDelay = (getVideoModelDefinition(task.model)?.pollIntervalSeconds ?? 15) * 1000
        videoPollingTimers.set(taskId, setTimeout(poll, retryDelay))
      }
    }
  }

  void poll().catch(console.error)
}

function stopPolling(taskId: string) {
  polling.delete(taskId)
  const timer = videoPollingTimers.get(taskId)
  if (timer) {
    clearTimeout(timer)
    videoPollingTimers.delete(taskId)
  }
}

// 初始化
requestPersistentStorage().then((granted) => {
  if (granted) {
    console.log('Persistent storage granted')
  }
})
