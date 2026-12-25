import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, normalizeSettings } from './lib/apiProfiles'

const clientState = vi.hoisted(() => ({ settings: {} as import('./types').AppSettings, showToast: vi.fn() }))

vi.mock('./lib/videoDb', () => ({
  getVideoTask: vi.fn(),
  replaceH3Key: vi.fn(),
  getMedia: vi.fn(async () => undefined),
  getAllVideoTasks: vi.fn(async () => []),
  putVideoTask: vi.fn(async () => undefined),
  deleteVideoTask: vi.fn(),
  deleteMedia: vi.fn(),
  uploadMediaFile: vi.fn(async () => 'saved-frame'),
  requestPersistentStorage: vi.fn(async () => false),
}))
vi.mock('./lib/videoApi', () => ({
  submitVideoTask: vi.fn(async () => { throw new Error('视频服务当前繁忙，请稍后重试') }),
  pollVideoTask: vi.fn(),
  downloadVideoContent: vi.fn(),
  formatVideoTaskError: (value: string) => value,
}))
vi.mock('./store', () => ({ useStore: { getState: () => clientState } }))

import { getAllVideoTasks, getVideoTask, replaceH3Key, getMedia, putVideoTask, uploadMediaFile } from './lib/videoDb'
import { downloadVideoContent, pollVideoTask, submitVideoTask } from './lib/videoApi'
import { sdAdapter } from './lib/videoAdapters/sd'
import { belongsToProjectVideo, pauseProjectVideo, resumeProjectVideo, retryH3Save, linkH3Task, encryptVideoTask, reauthorizeVideoTask, useVideoStore } from './videoStore'

beforeEach(() => {
  vi.mocked(getMedia).mockReset().mockResolvedValue(undefined)
  clientState.settings = normalizeSettings({ ...DEFAULT_SETTINGS, profiles: DEFAULT_SETTINGS.profiles.map((profile) => ({ ...profile, apiKey: 'mock-user-video-key' })) })
  vi.stubGlobal('crypto', { getRandomValues: globalThis.crypto.getRandomValues.bind(globalThis.crypto) })
  useVideoStore.setState({ tasks: [], uploadingFiles: new Set(), isGenerating: false, inputMode: 'create', firstFrameId: null, lastFrameId: null, refImageIds: [], refVideoIds: [], refAudioIds: [], refItems: [], sourceVideoId: null, prompt: 'A fox walking' })
  useVideoStore.getState().setModel('grok-imagine-video-1.5')
})

describe('SD media workbench tasks', () => {
  it('keeps offline Wan history intact while preventing a new request from a saved draft', async () => {
    useVideoStore.getState().setModel('wan3.0-video-720p')
    const history: import('./lib/videoTypes').VideoTaskRecord = {
      id: 'wan-history', model: 'wan3.0-video-720p', status: 'done', adapter: 'wan', prompt: 'past video',
      mode: 't2v', params: { duration: 8, resolution: '720p', aspectRatio: '16:9', audio: false, n: 1 },
      inputs: { refImageIds: [], refVideoIds: [], refAudioIds: [] },
      error: null, createdAt: 1, finishedAt: 2, elapsed: 1,
    }
    useVideoStore.setState({ tasks: [history] })
    useVideoStore.getState().reuseTaskConfig(history.id)
    await useVideoStore.getState().generateVideo()
    expect(submitVideoTask).not.toHaveBeenCalled()
    expect(useVideoStore.getState().tasks).toEqual([history])
    expect(clientState.showToast).toHaveBeenCalledWith('该视频模型已下线，请选择其他模型', 'info')
    useVideoStore.getState().setModel('sd2-933-3')
    await useVideoStore.getState().generateVideo()
    expect(submitVideoTask).toHaveBeenCalledOnce()
  })
  it.each([['sd2-933-3', 45, 8], ['sd2-933-全', 60, 8], ['sd2.5-10-全', 37.5, 30]] as const)('saves %s exact per-task credits and authenticated adapter snapshot', async (model, credits, duration) => {
    useVideoStore.getState().setModel(model)
    useVideoStore.getState().setParams({ n: 4 })
    await useVideoStore.getState().generateVideo()
    expect(useVideoStore.getState().tasks).toHaveLength(1)
    expect(useVideoStore.getState().tasks[0]).toMatchObject({ model, adapter: 'sdMedia', estimatedCredits: credits, params: { duration, resolution: '720p', aspectRatio: '16:9', n: 1 }, apiProfile: { apiKey: 'mock-user-video-key', apiProxy: true } })
  })

  it('trims unsupported materials and stale parameters when switching models', () => {
    useVideoStore.getState().setModel('wan3.0-video-720p')
    useVideoStore.getState().setInputMode('reference')
    for (let index = 0; index < 10; index++) useVideoStore.getState().addRefImage(`i${index}`)
    for (let index = 0; index < 5; index++) {
      useVideoStore.getState().addRefVideo(`v${index}`)
      useVideoStore.getState().addRefAudio(`a${index}`)
    }
    useVideoStore.getState().setModel('sd2-933-3')
    expect(useVideoStore.getState().refImageIds).toHaveLength(9)
    expect(useVideoStore.getState().refVideoIds).toHaveLength(3)
    expect(useVideoStore.getState().refAudioIds).toHaveLength(3)
    useVideoStore.getState().setModel('sd2.5-10-全')
    expect(useVideoStore.getState().refVideoIds).toEqual([])
    expect(useVideoStore.getState().refAudioIds).toEqual([])
    expect(useVideoStore.getState().params).toMatchObject({ duration: 30, resolution: '720p', aspectRatio: '16:9', n: 1 })
    useVideoStore.getState().addRefImage('i10')
    expect(() => useVideoStore.getState().addRefImage('i11')).toThrow(/10/)
  })

  it.each(['queued', 'transient-error'] as const)('waits 30 seconds between queries after %s', async state => {
    vi.useFakeTimers()
    vi.mocked(pollVideoTask).mockReset().mockResolvedValue({ status: 'queued', progress: 0 })
    if (state === 'transient-error') vi.mocked(pollVideoTask).mockRejectedValueOnce(new Error('查询失败（503）：中转站暂时不可用，请稍后重试'))
    vi.mocked(submitVideoTask).mockResolvedValueOnce({ remoteTaskId: 'new-sd-task', status: 'queued', recoverable: true })
    useVideoStore.getState().setModel('sd2-933-全')
    await useVideoStore.getState().generateVideo()
    await vi.advanceTimersByTimeAsync(0)
    expect(pollVideoTask).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(29_999)
    expect(pollVideoTask).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(pollVideoTask).toHaveBeenCalledTimes(2)
  })
})

describe('H3 reference credit estimates saved with tasks', () => {
  it.each(['1080p', '2k'] as const)('clamps H3 duration when switching to %s', (resolution) => {
    useVideoStore.getState().setModel('MiniMax-H3')
    useVideoStore.getState().setParams({ duration: 30, resolution: '480p' })
    expect(useVideoStore.getState().params.duration).toBe(30)
    useVideoStore.getState().setParams({ resolution })
    expect(useVideoStore.getState().params).toMatchObject({ duration: 15, resolution })
    useVideoStore.getState().setParams({ duration: 30, resolution: '768p' })
    expect(useVideoStore.getState().params.duration).toBe(30)
  })

  it.each([['480p', 69.25], ['768p', 106.25]] as const)('saves all doubled %s costs for long output per task', async (resolution, credits) => {
    useVideoStore.getState().setModel('MiniMax-H3')
    useVideoStore.getState().setParams({ duration: 16, resolution, n: 2 })
    useVideoStore.getState().setInputMode('reference')
    for (let i = 0; i < 6; i++) useVideoStore.getState().addRefImage(`image-${i}`)
    useVideoStore.getState().addRefVideo('clip')
    useVideoStore.getState().addRefAudio('audio')
    vi.mocked(getMedia).mockResolvedValue({ id: 'clip', blob: new Blob(['video']), mime: 'video/mp4', size: 5, source: 'upload', uploadedAt: 0, duration: 10 })
    await useVideoStore.getState().generateVideo()
    expect(useVideoStore.getState().tasks).toHaveLength(2)
    expect(useVideoStore.getState().tasks.every(task => task.estimatedCredits === credits)).toBe(true)
  })
  it.each([['768p', 23.75], ['2k', 46.25]] as const)('saves the %s estimate per task when creating two videos', async (resolution, credits) => {
    useVideoStore.getState().setModel('MiniMax-H3')
    useVideoStore.getState().setParams({ duration: 4, resolution, n: 2 })
    useVideoStore.getState().setInputMode('reference')
    for (let i = 0; i < 7; i++) useVideoStore.getState().addRefImage(`image-${i}`)
    useVideoStore.getState().addRefVideo('clip')
    useVideoStore.getState().addRefAudio('audio')
    vi.mocked(getMedia).mockResolvedValue({ id: 'clip', blob: new Blob(['video']), mime: 'video/mp4', size: 5, source: 'upload', uploadedAt: 0, duration: 10 })
    await useVideoStore.getState().generateVideo()
    expect(useVideoStore.getState().tasks).toHaveLength(2)
    expect(useVideoStore.getState().tasks.every(task => task.estimatedCredits === credits)).toBe(true)
  })

  it('omits the full estimate when a reference video duration is unavailable', async () => {
    useVideoStore.getState().setModel('MiniMax-H3')
    useVideoStore.getState().setInputMode('reference')
    useVideoStore.getState().addRefVideo('unknown-clip')
    await useVideoStore.getState().generateVideo()
    expect(useVideoStore.getState().tasks).toHaveLength(1)
    expect(useVideoStore.getState().tasks[0].estimatedCredits).toBeUndefined()
  })
})
afterEach(() => {
  for (const task of useVideoStore.getState().tasks) useVideoStore.getState().cancelTask(task.id)
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('video workbench on LAN HTTP', () => {
  it('aborts reference uploads when a queued task is canceled', async () => {
    let entered = false
    let signal: AbortSignal | undefined
    let release!: () => void
    vi.mocked(submitVideoTask).mockImplementationOnce(async (_task, submittedSignal) => {
      entered = true
      signal = submittedSignal
      await new Promise<void>(resolve => { release = resolve })
      return { remoteTaskId: 'canceled-upload', status: 'queued', recoverable: true }
    })
    useVideoStore.getState().setModel('sd2-933-3')
    const pending = useVideoStore.getState().generateVideo()
    await vi.waitFor(() => expect(entered).toBe(true))
    useVideoStore.getState().cancelTask(useVideoStore.getState().tasks[0].id)
    release()
    await pending
    expect(signal?.aborted).toBe(true)
    expect(useVideoStore.getState().tasks[0].status).toBe('canceled')
  })
  it('applies Wan limits by media type before saving a local file', async () => {
    useVideoStore.getState().setModel('wan3.0-video-720p')
    const clip = new File([new Uint8Array(31 * 1024 * 1024)], 'reference.mp4', { type: 'video/mp4' })
    await expect(useVideoStore.getState().uploadFile(clip)).resolves.toBe('saved-frame')
    await expect(useVideoStore.getState().uploadFile(new File(['audio'], 'song.m4a', { type: 'audio/mp4' }))).rejects.toThrow(/MP3|WAV/)
    await expect(useVideoStore.getState().uploadFile(new File([new Uint8Array(16 * 1024 * 1024)], 'song.wav', { type: 'audio/wav' }))).rejects.toThrow(/15 MB/)
  })
  it('clamps Wan duration only for active video references and restores the range when removed', () => {
    useVideoStore.getState().setModel('wan3.0-video-720p')
    useVideoStore.getState().setParams({ duration: 30 })
    expect(useVideoStore.getState().params.duration).toBe(30)
    useVideoStore.getState().setInputMode('reference')
    useVideoStore.getState().addRefVideo('clip')
    expect(useVideoStore.getState().params.duration).toBe(15)
    useVideoStore.getState().setParams({ duration: 30 })
    expect(useVideoStore.getState().params.duration).toBe(15)
    useVideoStore.getState().setInputMode('create')
    useVideoStore.getState().setParams({ duration: 30 })
    expect(useVideoStore.getState().params.duration).toBe(30)
    useVideoStore.getState().setInputMode('reference')
    expect(useVideoStore.getState().params.duration).toBe(15)
    useVideoStore.getState().removeRefVideo('clip')
    useVideoStore.getState().setParams({ duration: 30 })
    expect(useVideoStore.getState().params.duration).toBe(30)
  })
  it('tracks and completes an upload without crypto.randomUUID', async () => {
    const file = new File(['image'], 'image.png', { type: 'image/png' })
    await expect(useVideoStore.getState().uploadFile(file)).resolves.toBe('saved-frame')
    expect(uploadMediaFile).toHaveBeenCalledWith(file, 'upload')
    expect(useVideoStore.getState().uploadingFiles.size).toBe(0)
  })

  it('creates a task and preserves submission failure feedback without crypto.randomUUID', async () => {
    vi.mocked(submitVideoTask).mockImplementationOnce(async () => { throw new Error('视频服务当前繁忙，请稍后重试') })
    await useVideoStore.getState().generateVideo()
    expect(submitVideoTask).toHaveBeenCalledOnce()
    expect(useVideoStore.getState().tasks).toEqual(expect.arrayContaining([expect.objectContaining({ status: 'error', error: '视频服务当前繁忙，请稍后重试' })]))
    expect(useVideoStore.getState().isGenerating).toBe(false)
  })

  it('clears the upload lock and propagates storage failures', async () => {
    vi.mocked(uploadMediaFile).mockRejectedValueOnce(new Error('存储空间不足'))
    await expect(useVideoStore.getState().uploadFile(new File(['image'], 'image.png', { type: 'image/png' }))).rejects.toThrow('存储空间不足')
    expect(useVideoStore.getState().uploadingFiles.size).toBe(0)
  })
})

describe('video credentials from the current settings', () => {
  it.each(['grok-imagine-video-1.5', 'MiniMax-H3', 'gemini-omni-flash-10s'])('uses the user API Key for %s', async (model) => {
    useVideoStore.getState().setModel(model)
    await useVideoStore.getState().generateVideo()
    expect(vi.mocked(submitVideoTask).mock.calls[0][0].apiProfile?.apiKey).toBe('mock-user-video-key')
  })

  it('rejects a missing key without creating a task or sending a request', async () => {
    clientState.settings = normalizeSettings(DEFAULT_SETTINGS)
    await useVideoStore.getState().generateVideo()
    expect(submitVideoTask).not.toHaveBeenCalled()
    expect(useVideoStore.getState().tasks).toEqual([])
    expect(clientState.showToast).toHaveBeenCalledWith('请先在设置 → API 配置中填写 API Key', 'error')
    expect(useVideoStore.getState().isGenerating).toBe(false)
  })
})

describe('Omni capabilities in the workbench', () => {
  it('clears tail frames and unsupported references on model switch and limits images to seven', () => {
    useVideoStore.getState().setModel('MiniMax-H3')
    useVideoStore.getState().setFirstFrame('first')
    useVideoStore.getState().setLastFrame('last')
    useVideoStore.getState().setInputMode('reference')
    useVideoStore.getState().setReferenceItems([
      ...Array.from({ length: 9 }, (_, index) => ({ id: `image-${index}`, type: 'image' as const })),
      { id: 'video', type: 'video' }, { id: 'audio', type: 'audio' },
    ])
    useVideoStore.getState().setModel('gemini-omni-flash-10s')
    const state = useVideoStore.getState()
    expect(state.lastFrameId).toBeNull()
    expect(state.refImageIds).toHaveLength(7)
    expect(state.refVideoIds).toEqual([])
    expect(state.refAudioIds).toEqual([])
    expect(state.refItems.every((item) => item.type === 'image')).toBe(true)
    expect(() => state.addRefImage('eighth')).toThrow(/7/)
    expect(() => state.addRefVideo('video')).toThrow(/不支持/)
    expect(state.params).toMatchObject({ duration: 10, resolution: '720p', n: 1 })
  })

  it('creates one reference task with image inputs and downloads completed content into media storage', async () => {
    const { pollVideoTask, downloadVideoContent } = await import('./lib/videoApi')
    vi.mocked(submitVideoTask).mockResolvedValueOnce({ remoteTaskId: 'remote-omni', status: 'queued', recoverable: true })
    vi.mocked(pollVideoTask).mockResolvedValueOnce({ status: 'succeeded' })
    vi.mocked(downloadVideoContent).mockResolvedValueOnce(new Blob(['video'], { type: 'video/mp4' }))
    useVideoStore.getState().setModel('gemini-omni-flash-10s')
    useVideoStore.getState().setInputMode('reference')
    useVideoStore.getState().addRefImage('image')
    await useVideoStore.getState().generateVideo()
    await vi.waitFor(() => expect(useVideoStore.getState().tasks[0]?.status).toBe('done'))
    expect(submitVideoTask).toHaveBeenCalledOnce()
    expect(vi.mocked(submitVideoTask).mock.calls[0][0]).toMatchObject({ adapter: 'omni', mode: 'ref2v', inputs: { refImageIds: ['image'], refVideoIds: [], refAudioIds: [] } })
    expect(downloadVideoContent).toHaveBeenCalledWith('remote-omni', expect.objectContaining({ adapter: 'omni' }))
    expect(uploadMediaFile).toHaveBeenCalledWith(expect.objectContaining({ type: 'video/mp4' }), 'generated')
  })
})

describe('SD models in the workbench', () => {
  it('shows processing while completed content is downloaded and clears it after local storage', async () => {
    let finishDownload!: (blob: Blob) => void
    vi.mocked(submitVideoTask).mockResolvedValueOnce({ remoteTaskId: 'processing-task', status: 'queued', recoverable: true })
    vi.mocked(pollVideoTask).mockResolvedValueOnce({ status: 'succeeded' })
    vi.mocked(downloadVideoContent).mockImplementationOnce(() => new Promise(resolve => { finishDownload = resolve }))
    await useVideoStore.getState().generateVideo()
    await vi.waitFor(() => expect(downloadVideoContent).toHaveBeenCalled())
    const processing = useVideoStore.getState().tasks[0]
    expect(processing).toMatchObject({ status: 'running', processing: true })
    finishDownload(new Blob(['video'], { type: 'video/mp4' }))
    await vi.waitFor(() => expect(useVideoStore.getState().tasks[0]).toMatchObject({ status: 'done', processing: false }))
  })

  it.each(['sd2.0-15s', 'sd2.5-30s', 'sd2-933-3', 'sd2-933-全', 'sd2.5-10-全'])('downloads and stores completed %s content without a video URL', async (model) => {
    vi.mocked(submitVideoTask).mockResolvedValueOnce({ remoteTaskId: 'remote-sd', status: 'queued', recoverable: true })
    vi.mocked(pollVideoTask).mockResolvedValueOnce({ status: 'succeeded', progress: 100 })
    vi.mocked(downloadVideoContent).mockResolvedValueOnce(new Blob(['sd-video'], { type: 'video/mp4' }))
    useVideoStore.getState().setModel(model)
    useVideoStore.getState().setInputMode('reference')
    useVideoStore.getState().addRefImage('image')
    await useVideoStore.getState().generateVideo()
    await vi.waitFor(() => expect(useVideoStore.getState().tasks[0]?.status).toBe('done'))
    expect(submitVideoTask).toHaveBeenCalledOnce()
    expect(downloadVideoContent).toHaveBeenCalledWith('remote-sd', expect.objectContaining({ model, adapter: ['sd2.0-15s', 'sd2.5-30s'].includes(model) ? 'sd' : 'sdMedia' }))
    expect(uploadMediaFile).toHaveBeenCalledWith(expect.objectContaining({ type: 'video/mp4' }), 'generated')
    await vi.waitFor(() => expect(putVideoTask).toHaveBeenCalledWith(expect.objectContaining({ model, status: 'done', outputVideoId: 'saved-frame', progress: 100 })))
  })

  it('stops a completed task when the object response is not a video', async () => {
    vi.mocked(submitVideoTask).mockResolvedValueOnce({ remoteTaskId: 'remote-invalid-video', status: 'queued', recoverable: true })
    vi.mocked(pollVideoTask).mockResolvedValueOnce({ status: 'succeeded', videoUrl: 'https://cdn.example.test/result.mp4' })
    vi.mocked(downloadVideoContent).mockRejectedValueOnce(new Error('下载结果不是视频文件，请检查中转站返回的 object 地址'))
    useVideoStore.getState().setModel('sd2-933-3')
    await useVideoStore.getState().generateVideo()
    await vi.waitFor(() => expect(useVideoStore.getState().tasks[0]?.status).toBe('error'))
    expect(uploadMediaFile).not.toHaveBeenCalledWith(expect.anything(), 'generated')
    expect(useVideoStore.getState().tasks[0]).toMatchObject({ status: 'error', processing: false, error: '下载结果不是视频文件，请检查中转站返回的 object 地址' })
  })

  it('keeps polling a long SD task every fifteen seconds without resubmitting it', async () => {
    vi.useFakeTimers()
    vi.mocked(submitVideoTask).mockResolvedValueOnce({ remoteTaskId: 'remote-long-sd', status: 'queued', recoverable: true })
    let polls = 0
    vi.mocked(pollVideoTask).mockImplementation(async () => ({ status: ++polls <= 40 ? 'queued' : 'running', progress: 50 }))
    useVideoStore.getState().setModel('sd2.5-30s')
    await useVideoStore.getState().generateVideo()
    await vi.advanceTimersByTimeAsync(0)
    expect(pollVideoTask).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(14999)
    expect(pollVideoTask).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(pollVideoTask).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(20 * 60 * 1000 - 15000)
    expect(pollVideoTask).toHaveBeenCalledTimes(81)
    expect(submitVideoTask).toHaveBeenCalledOnce()
    expect(downloadVideoContent).not.toHaveBeenCalled()
    expect(useVideoStore.getState().tasks[0]).toMatchObject({ remoteTaskId: 'remote-long-sd', status: 'running' })
  })

  it('stores a safe final failure reason and stops polling without a content download or resubmission', async () => {
    vi.useFakeTimers()
    const result = sdAdapter.parsePoll({ status: 'failed', progress: 100, error: { message: 'Content does not meet the requirements' } })
    vi.mocked(submitVideoTask).mockResolvedValueOnce({ remoteTaskId: 'remote-failed-sd', status: 'queued', recoverable: true })
    vi.mocked(pollVideoTask).mockResolvedValueOnce(result)
    useVideoStore.getState().setModel('sd2.0-15s')
    await useVideoStore.getState().generateVideo()
    await vi.advanceTimersByTimeAsync(0)
    const failed = useVideoStore.getState().tasks[0]
    expect(failed).toMatchObject({ status: 'error', error: result.error, remoteTaskId: 'remote-failed-sd' })
    await vi.waitFor(() => expect(putVideoTask).toHaveBeenCalledWith(expect.objectContaining({ status: 'error', error: result.error })))
    await vi.advanceTimersByTimeAsync(20 * 60 * 1000)
    expect(pollVideoTask).toHaveBeenCalledOnce()
    expect(submitVideoTask).toHaveBeenCalledOnce()
    expect(downloadVideoContent).not.toHaveBeenCalled()
  })

  it.each([['sd2.0-15s', 15], ['sd2.5-30s', 30]] as const)('switches to %s without tail frames, video/audio, or stale parameters', async (model, seconds) => {
    useVideoStore.getState().setModel('MiniMax-H3')
    useVideoStore.getState().setLastFrame('tail')
    useVideoStore.getState().setFirstFrame('image')
    useVideoStore.getState().setReferenceItems([{ id: 'ref', type: 'image' }, { id: 'video', type: 'video' }, { id: 'audio', type: 'audio' }])
    useVideoStore.getState().setParams({ n: 4 })
    useVideoStore.getState().setModel(model)
    expect(useVideoStore.getState()).toMatchObject({ mode: 'i2v', lastFrameId: null, refVideoIds: [], refAudioIds: [], params: { duration: seconds, resolution: '720p', n: 1 } })
    await useVideoStore.getState().generateVideo()
    expect(submitVideoTask).toHaveBeenCalledOnce()
    expect(vi.mocked(submitVideoTask).mock.calls[0][0]).toMatchObject({ model, adapter: 'sd', mode: 'i2v', params: { duration: seconds, n: 1 }, inputs: { firstFrameId: 'image', refImageIds: [], refVideoIds: [], refAudioIds: [] }, apiProfile: { apiKey: 'mock-user-video-key', apiProxy: true } })
  })

  it.each(['sd2.0-15s', 'sd2.5-30s'])('supports 30 references for %s and rejects the thirty-first', (model) => {
    useVideoStore.getState().setModel(model)
    useVideoStore.getState().setInputMode('reference')
    for (let index = 0; index < 30; index++) useVideoStore.getState().addRefImage(`image-${index}`)
    expect(useVideoStore.getState().refImageIds).toHaveLength(30)
    expect(() => useVideoStore.getState().addRefImage('extra')).toThrow(/30/)
    expect(() => useVideoStore.getState().addRefVideo('video')).toThrow(/不支持/)
    expect(() => useVideoStore.getState().addRefAudio('audio')).toThrow(/不支持/)
  })

  it('rejects unsupported formats and oversize uploads before saving media', async () => {
    useVideoStore.getState().setModel('sd2.5-30s')
    await expect(useVideoStore.getState().uploadFile(new File(['image'], 'image.gif', { type: 'image/gif' }))).rejects.toThrow(/JPEG|PNG|WEBP/)
    const oversized = new File(['image'], 'image.png', { type: 'image/png' })
    Object.defineProperty(oversized, 'size', { value: 15 * 1024 * 1024 + 1 })
    await expect(useVideoStore.getState().uploadFile(oversized)).rejects.toThrow(/15/)
    expect(uploadMediaFile).not.toHaveBeenCalled()
    expect(useVideoStore.getState().uploadingFiles.size).toBe(0)
  })
})

describe('Grok fixed task pricing', () => {
  it.each([
    { duration: 1, resolution: '480p' as const, firstFrameId: null },
    { duration: 15, resolution: '1080p' as const, firstFrameId: 'saved-frame' },
  ])('records 15 credits for $duration seconds at $resolution', async ({ duration, resolution, firstFrameId }) => {
    useVideoStore.getState().setParams({ duration, resolution, aspectRatio: '1:1' })
    useVideoStore.getState().setFirstFrame(firstFrameId)
    await useVideoStore.getState().generateVideo()
    expect(vi.mocked(submitVideoTask).mock.calls[0][0].estimatedCredits).toBe(15)
    expect(useVideoStore.getState().tasks[0].estimatedCredits).toBe(15)
  })
})

describe('H3 task credential replacement', () => {
  const row = {
    id: 'to-protect',
    remoteTaskId: 'remote',
    adapter: 'h3',
    status: 'running',
    apiProfile: { profileId: 'old', baseUrl: 'https://vip.aittco.com', apiKey: 'fixture', apiProxy: false },
  } as import('./lib/videoTypes').VideoTaskRecord
  it('pauses without rewriting encrypted jobs when workbench is disabled', () => {
    vi.stubGlobal('window', {})
    const task = { ...row, apiProfile: { ...row.apiProfile!, apiKey: '', sealedH3: 'v1:AAAA' } }
    useVideoStore.setState({ tasks: [task] })
    vi.mocked(pollVideoTask).mockClear()
    useVideoStore.getState().recoverTasks()
    expect(pollVideoTask).not.toHaveBeenCalled()
    expect(useVideoStore.getState().tasks[0]).toEqual(task)
    expect(clientState.showToast).toHaveBeenCalledWith(expect.stringContaining('已暂停'), 'info')
  })
  it('retains encrypted data until the user restores system access', async () => {
    vi.stubGlobal('window', { workbench: {} })
    const task = { ...row, apiProfile: { ...row.apiProfile!, apiKey: '', sealedH3: 'v1:AAAA' } }
    useVideoStore.setState({ tasks: [task] })
    vi.mocked(pollVideoTask)
      .mockReset()
      .mockRejectedValueOnce(Error('无法读取视频任务凭据，请检查系统加密授权'))
    useVideoStore.getState().recoverTasks()
    await vi.waitFor(() =>
      expect(clientState.showToast).toHaveBeenCalledWith(
        expect.stringContaining('重新授权'),
        'error',
      ),
    )
    expect(useVideoStore.getState().tasks[0]).toMatchObject({ ...task, apiProfile: { ...task.apiProfile, needsH3Auth: true } })
  })
  it('keeps the original key on failure, retries and does not resurrect plaintext on the next write', async () => {
    useVideoStore.setState({ tasks: [row] })
    const bridge = { sealH3: vi.fn(async () => 'v1:AAAA') }
    vi.mocked(getVideoTask).mockResolvedValue(row)
    vi.mocked(replaceH3Key).mockRejectedValueOnce(Error('abort')).mockResolvedValueOnce(undefined)
    await expect(encryptVideoTask(row.id, bridge)).rejects.toThrow()
    expect(useVideoStore.getState().tasks[0].apiProfile?.apiKey).toBe('fixture')
    await encryptVideoTask(row.id, bridge)
    await useVideoStore.getState().setTasksFavorite([row.id], true)
    const saved = vi.mocked(putVideoTask).mock.calls.at(-1)![0]
    expect(saved.apiProfile).toMatchObject({ apiKey: '', sealedH3: 'v1:AAAA' })
    vi.mocked(getVideoTask).mockResolvedValue(saved)
    await encryptVideoTask(row.id, bridge)
    expect(bridge.sealH3).toHaveBeenCalledTimes(2)
    useVideoStore.getState().cancelTask(row.id)
    expect(useVideoStore.getState().tasks[0].apiProfile?.sealedH3).toBeUndefined()
  })
  it('does not overwrite a task canceled during encryption', async () => {
    const task = { ...row, id: 'cancel-during-seal' }
    useVideoStore.setState({ tasks: [task] })
    vi.mocked(getVideoTask).mockResolvedValue(task)
    vi.mocked(replaceH3Key).mockClear()
    const bridge = {
      sealH3: async () => {
        useVideoStore.getState().cancelTask(task.id)
        return 'v1:AAAA'
      },
    }
    await expect(encryptVideoTask(task.id, bridge)).rejects.toThrow('TASK_CHANGED')
    expect(replaceH3Key).not.toHaveBeenCalled()
  })
})

describe('new native H3 task credentials', () => {
  function desktop() {
    const protectH3 = vi.fn(async (task: { remoteId: string | null }) => (task.remoteId ? 'v1:AAAA' : null))
    vi.stubGlobal('window', { workbench: { protectH3 } })
    useVideoStore.getState().setModel('MiniMax-H3')
    useVideoStore.getState().setParams({ duration: 6, n: 1 })
    vi.mocked(submitVideoTask)
      .mockReset()
      .mockResolvedValue({ remoteTaskId: 'job-123', status: 'queued', recoverable: true })
    vi.mocked(pollVideoTask).mockReset().mockResolvedValue({ status: 'running', progress: 1 })
    return protectH3
  }
  const account = { accountId: 'ephemeral-id', mask:'••••1234' }
  it('checks scoped H3 references and the quoted duration before sending only active inputs', async () => {
    desktop()
    vi.stubGlobal('window', { workbench: { h3Account: async () => account } })
    const scope = { owner: 'alice', project: 'spring', task: 'story', stepId: 'chapter' }
    const draft = {
      scope, prompt: 'river', params: { ...useVideoStore.getState().params, resolution: '768p' as const }, firstFrameId: null, lastFrameId: null,
      references: [{ id: 'clip', type: 'video' as const }], referenceSeconds: 2, onError: vi.fn(),
    }
    useVideoStore.setState({ firstFrameId: 'classic-frame', refItems: [{ type: 'image', id: 'classic' }] })
    const media = { id: 'clip', blob: new Blob(['clip']), size: 4, mime: 'video/webm', source: 'upload' as const, duration: 2, uploadedAt: 1 }
    vi.mocked(getMedia).mockResolvedValueOnce({ ...media, workbench: { ...scope, project: 'other' } })
      .mockResolvedValueOnce({ ...media, workbench: scope, duration: 3 })
      .mockResolvedValue({ ...media, workbench: scope })
    for (const invalid of [draft, draft, { ...draft, references: [] }, { ...draft, firstFrameId: 'mixed' },
      { ...draft, references: Array(4).fill(draft.references[0]) }]) {
      await useVideoStore.getState().generateVideo(account, invalid)
    }
    expect(draft.onError).toHaveBeenCalledTimes(5)
    expect(submitVideoTask).not.toHaveBeenCalled()
    vi.mocked(submitVideoTask).mockResolvedValueOnce({remoteTaskId:'accepted', status:'queued', recoverable:true, sealedH3:'v1:BBBB'})
    await useVideoStore.getState().generateVideo(account, draft)
    expect(submitVideoTask).toHaveBeenCalledOnce()
    const [row] = useVideoStore.getState().tasks
    expect(row).toMatchObject({ workbench: scope, mode: 'ref2v', estimatedCredits: 17.5 })
    expect(row.inputs).toEqual({ refVideoIds: ['clip'], refImageIds: [], refAudioIds: [], refItems: draft.references })
    expect(useVideoStore.getState().firstFrameId).toBe('classic-frame')
  })
  it('submits scoped frames without changing the classic draft or duplicating a project poll', async () => {
    desktop()
    vi.stubGlobal('window', { workbench: { h3Account: async () => account } })
    vi.mocked(submitVideoTask).mockResolvedValueOnce({remoteTaskId:'accepted', status:'queued', recoverable:true, sealedH3:'v1:BBBB'})
    useVideoStore.setState({ prompt: 'classic', firstFrameId: 'old', mode: 'i2v' })
    const scope = { owner: 'alice', project: 'spring', task: 'story' }
    const draft = { scope, prompt: 'river', params: useVideoStore.getState().params,
      firstFrameId: 'new', lastFrameId: 'finish', onError: vi.fn() }
    await useVideoStore.getState().generateVideo(account, draft)
    const [row] = useVideoStore.getState().tasks
    expect(row).toMatchObject({ workbench: scope, mode: 'flf2v', prompt: 'river', inputs: { firstFrameId: 'new', lastFrameId: 'finish' } })
    expect(useVideoStore.getState()).toMatchObject({ prompt: 'classic', mode: 'i2v', firstFrameId: 'old' })
    expect(belongsToProjectVideo(row, 'alice', 'spring')).toBe(true)
    expect(belongsToProjectVideo(row, 'bob', 'spring')).toBe(false)
    expect(belongsToProjectVideo(row, 'alice', 'summer')).toBe(false)
    expect(belongsToProjectVideo({ ...row, workbench: undefined }, 'alice', 'spring')).toBe(false)
    useVideoStore.getState().recoverTasks()
    resumeProjectVideo(row.id, 'alice', 'spring')
    resumeProjectVideo(row.id, 'bob', 'spring', true)
    expect(pollVideoTask).toHaveBeenCalledOnce()
    expect(submitVideoTask).toHaveBeenCalledOnce()
    expect(JSON.stringify(vi.mocked(putVideoTask).mock.calls)).not.toContain(account.accountId)
  })
  it('resumes only the active project after a cold load and never resubmits', async () => {
    desktop()
    vi.stubGlobal('window', { workbench: { h3Account: async () => account } })
    vi.mocked(getAllVideoTasks).mockResolvedValueOnce([{
      id: 'cold', model: 'MiniMax-H3', status: 'queued', adapter: 'h3', remoteTaskId: 'accepted',
      workbench: { owner: 'alice', project: 'spring', task: 'story' },
      apiProfile: { apiKey: '', profileId:'workbench', sealedH3:'v1:BBBB', apiProxy: false, baseUrl:'https://vip.aittco.com/v1' },
      prompt: 'river', mode: 't2v', params: useVideoStore.getState().params,
      inputs: { refImageIds: [], refAudioIds: [], refVideoIds: [] }, error: null, createdAt: 1, elapsed: null, finishedAt: null,
    }])
    await useVideoStore.getState().loadTasks()
    resumeProjectVideo('cold', 'bob', 'spring')
    resumeProjectVideo('cold', 'alice', 'summer')
    expect(pollVideoTask).not.toHaveBeenCalled()
    resumeProjectVideo('cold', 'alice', 'spring')
    expect(pollVideoTask).toHaveBeenCalledOnce()
    await pauseProjectVideo('cold', 'alice', 'spring')
    resumeProjectVideo('cold', 'alice', 'spring')
    expect(pollVideoTask).toHaveBeenCalledOnce()
    resumeProjectVideo('cold', 'alice', 'spring', true)
    expect(pollVideoTask).toHaveBeenCalledTimes(2)
    expect(submitVideoTask).not.toHaveBeenCalled()
  })
  it('uses only a selected account and saves only the task-bound ciphertext', async () => {
    const protect = desktop()
    clientState.settings = normalizeSettings(DEFAULT_SETTINGS)
    vi.stubGlobal('window', { workbench: { protectH3:protect, h3Account:async () => account } })
    vi.mocked(submitVideoTask).mockResolvedValueOnce({remoteTaskId:'accepted',status:'queued',recoverable:true,sealedH3:'v1:BBBB'})
    await useVideoStore.getState().generateVideo(account)
    expect(protect).not.toHaveBeenCalled()
    expect(submitVideoTask).toHaveBeenCalledWith(expect.objectContaining({
      apiProfile:expect.objectContaining({apiKey:'',profileId:'workbench'}),
    }),expect.any(AbortSignal),account.accountId)
    expect(JSON.stringify(vi.mocked(putVideoTask).mock.calls)).not.toContain(account.accountId)
    expect(useVideoStore.getState().tasks[0].apiProfile).toMatchObject({apiKey:'',sealedH3:'v1:BBBB'})
    expect(useVideoStore.getState().tasks[0]).not.toHaveProperty('sealedH3')
  })
  it('does not fall back to a configured legacy key after rotation or disconnection', async () => {
    desktop()
    const h3Account = vi.fn().mockResolvedValueOnce({...account,accountId:'new'}).mockRejectedValueOnce(Error('NO_CREDENTIAL'))
    vi.stubGlobal('window', { workbench: { h3Account, protectH3:vi.fn() } })
    await useVideoStore.getState().generateVideo(account)
    await useVideoStore.getState().generateVideo(account)
    expect(h3Account).toHaveBeenCalledTimes(2)
    expect(submitVideoTask).not.toHaveBeenCalled()
    expect(useVideoStore.getState().tasks).toHaveLength(0)
  })
  it('preserves an accepted ID when the selected account cannot be sealed', async () => {
    const protect = desktop()
    vi.stubGlobal('window',{workbench:{h3Account:async () => account,protectH3:protect}})
    await useVideoStore.getState().generateVideo(account)
    expect(protect).not.toHaveBeenCalled()
    expect(useVideoStore.getState().tasks[0]).toMatchObject({remoteTaskId:'job-123',apiProfile:{needsH3Auth:true,apiKey:''}})
    expect(pollVideoTask).not.toHaveBeenCalled()
  })
  it('does not persist plaintext even on the first queued write', async () => {
    const protect = desktop()
    await useVideoStore.getState().generateVideo()
    expect(protect).toHaveBeenCalledTimes(2)
    expect(submitVideoTask).toHaveBeenCalledOnce()
    expect(vi.mocked(submitVideoTask).mock.calls[0][0].apiProfile?.apiKey).toBe('mock-user-video-key')
    expect(JSON.stringify(vi.mocked(putVideoTask).mock.calls)).not.toContain('mock-user-video-key')
    expect(useVideoStore.getState().tasks[0].apiProfile).toMatchObject({ apiKey: '', sealedH3: 'v1:AAAA' })
  })
  it('keeps an uncertain submission out of polling and never sends it twice', async () => {
    desktop()
    vi.mocked(submitVideoTask).mockRejectedValueOnce(Error('H3_RESULT_UNKNOWN'))
    await useVideoStore.getState().generateVideo()
    expect(useVideoStore.getState().tasks[0]).toMatchObject({ status: 'queued', submissionUncertain: true })
    useVideoStore.getState().recoverTasks()
    expect(submitVideoTask).toHaveBeenCalledOnce()
    expect(pollVideoTask).not.toHaveBeenCalled()
  })
  it('retries a local write after receiving the remote id without a second POST', async () => {
    desktop()
    vi.mocked(putVideoTask).mockResolvedValueOnce('initial').mockRejectedValueOnce(Error('aborted'))
    await useVideoStore.getState().generateVideo()
    expect(useVideoStore.getState().tasks[0]).toMatchObject({
      status: 'running',
      remoteTaskId: 'job-123',
      apiProfile: { sealedH3: 'v1:AAAA' },
    })
    expect(submitVideoTask).toHaveBeenCalledOnce()
    expect(pollVideoTask).toHaveBeenCalledOnce()
  })
  it('keeps a known ID visible until the user retries only the failed local save', async () => {
    desktop()
    vi.mocked(putVideoTask).mockImplementation(async (task) => {
      if (task.remoteTaskId === 'job-123') throw Error('disk full')
      return task.id
    })
    try {
      await useVideoStore.getState().generateVideo()
      const current = useVideoStore.getState().tasks[0]
      expect(current).toMatchObject({ receiptUnsaved: true, remoteTaskId: 'job-123' })
      vi.mocked(putVideoTask).mockResolvedValue('ok')
      await retryH3Save(current.id)
      expect(useVideoStore.getState().tasks[0].receiptUnsaved).toBeFalsy()
      expect(vi.mocked(putVideoTask).mock.calls.at(-1)![0].apiProfile?.needsH3Auth).toBe(true)
      expect(submitVideoTask).toHaveBeenCalledOnce()
    } finally {
      vi.mocked(putVideoTask).mockResolvedValue('ok')
    }
  })
  it('stops before a billable request if system storage fails', async () => {
    desktop().mockRejectedValueOnce(Error('secret'))
    await useVideoStore.getState().generateVideo()
    expect(submitVideoTask).not.toHaveBeenCalled()
    expect(useVideoStore.getState().tasks).toHaveLength(0)
    expect(JSON.stringify(clientState.showToast.mock.calls)).not.toContain('secret')
  })
  it('retains the remote id but no key if encryption fails after submission', async () => {
    desktop().mockResolvedValueOnce(null).mockRejectedValueOnce(Error('secret'))
    await useVideoStore.getState().generateVideo()
    expect(useVideoStore.getState().tasks[0]).toMatchObject({
      remoteTaskId: 'job-123',
      status: 'queued',
      apiProfile: { apiKey: '', needsH3Auth: true },
    })
    useVideoStore.getState().recoverTasks()
    expect(pollVideoTask).not.toHaveBeenCalled()
    expect(submitVideoTask).toHaveBeenCalledOnce()
  })
})

it('requires a fresh authorization after a 401 and only replaces the encrypted task on success', async () => {
  vi.stubGlobal('window', { workbench: {} })
  const task = {
    id: 'reauth-task',
    model: 'MiniMax-H3',
    remoteTaskId: 'job-123',
    status: 'running',
    adapter: 'h3',
    apiProfile: { profileId: 'original', baseUrl: 'https://vip.aittco.com', apiKey: '', sealedH3: 'v1:AAAA' },
  } as import('./lib/videoTypes').VideoTaskRecord
  useVideoStore.setState({ tasks: [task] })
  vi.mocked(pollVideoTask).mockReset().mockRejectedValueOnce(Error('查询失败（401）：密钥失效'))
  useVideoStore.getState().recoverTasks()
  await vi.waitFor(() => expect(useVideoStore.getState().tasks[0].apiProfile?.needsH3Auth).toBe(true))
  const paused = useVideoStore.getState().tasks[0]
  vi.mocked(getVideoTask).mockResolvedValue(paused)
  vi.mocked(replaceH3Key).mockClear()
  const bridge = { reauthorizeH3: vi.fn(async () => 'v1:BBBB').mockRejectedValueOnce(Error('FORBIDDEN')) }
  await expect(reauthorizeVideoTask(task.id, bridge)).rejects.toThrow('FORBIDDEN')
  expect(replaceH3Key).not.toHaveBeenCalled()
  expect(useVideoStore.getState().tasks[0]).toEqual(paused)
  await reauthorizeVideoTask(task.id, bridge)
  expect(bridge.reauthorizeH3).toHaveBeenCalledWith({
    localId: task.id,
    remoteId: task.remoteTaskId,
    profileId: 'original',
  })
  expect(useVideoStore.getState().tasks[0].apiProfile).toEqual({ ...task.apiProfile, sealedH3: 'v1:BBBB' })
  expect(submitVideoTask).not.toHaveBeenCalled()
})

it('recovers a cold local H3 row only by verified remote ID and keeps other providers intact', async () => {
  vi.stubGlobal('window', { workbench: {} })
  const task = {
    id: 'crash-row',
    adapter: 'h3',
    status: 'queued',
    model: 'MiniMax-H3',
    createdAt: 5,
    apiProfile: { profileId: 'old', apiKey: '', baseUrl: 'https://vip.aittco.com' },
  } as import('./lib/videoTypes').VideoTaskRecord
  const other = {
    ...task,
    id: 'other-row',
    apiProfile: { ...task.apiProfile!, baseUrl: 'https://other.invalid' },
  }
  vi.mocked(getAllVideoTasks).mockResolvedValueOnce([task, other])
  vi.mocked(pollVideoTask).mockReset().mockResolvedValue({ status: 'queued' })
  await useVideoStore.getState().loadTasks()
  useVideoStore.getState().recoverTasks()
  expect(useVideoStore.getState().tasks[0].submissionUncertain).toBe(true)
  expect(useVideoStore.getState().tasks[1]).toEqual(other)
  expect(pollVideoTask).not.toHaveBeenCalled()
  const bridge = { reauthorizeH3: vi.fn(async () => 'v1:AAAA').mockRejectedValueOnce(Error('FORBIDDEN')) }
  await expect(linkH3Task(task.id, '../wrong', bridge)).rejects.toThrow()
  expect(bridge.reauthorizeH3).not.toHaveBeenCalled()
  await expect(linkH3Task(task.id, 'job-1', bridge)).rejects.toThrow('FORBIDDEN')
  expect(useVideoStore.getState().tasks[0].remoteTaskId).toBeUndefined()
  await linkH3Task(task.id, 'job-1', bridge)
  expect(useVideoStore.getState().tasks[0]).toMatchObject({
    remoteTaskId: 'job-1',
    apiProfile: { apiKey: '', sealedH3: 'v1:AAAA' },
  })
  expect(pollVideoTask).toHaveBeenCalledOnce()
  expect(submitVideoTask).not.toHaveBeenCalled()
})
