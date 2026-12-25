import { afterEach, expect, it, vi } from 'vitest'
import { downloadVideoContent, pollVideoTask, submitVideoTask } from './videoApi'
import type { VideoTaskRecord } from './videoTypes'
import { desktopApiFetch } from './desktopApiFetch'

vi.mock('./desktopApiFetch', () => ({ desktopApiFetch: vi.fn() }))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

const task = {
  id: 'local',
  adapter: 'h3',
  status: 'running',
  remoteTaskId: 'remote',
  apiProfile: { profileId: 'old', apiKey: 'test-only', baseUrl: 'https://vip.aittco.com/v1' },
} as VideoTaskRecord

it('keeps desktop H3 recovery and download on fixed IPC endpoints', async () => {
  const resumeH3 = vi.fn(async () => ({ status: 'succeeded', progress: 100 }))
  const downloadH3 = vi.fn(async () => ({ bytes: new Uint8Array([1, 2, 3]), mime: 'video/webm' }))
  vi.stubGlobal('window', { workbench: { resumeH3, downloadH3 } })
  expect(await pollVideoTask('remote', task)).toEqual({ status: 'succeeded', progress: 100 })
  const file = await downloadVideoContent('remote', task)
  expect(file.type).toBe('video/webm')
  expect(file.size).toBe(3)
  for (const method of [resumeH3, downloadH3]) {
    expect(method).toHaveBeenCalledWith({
      localId: 'local',
      remoteId: 'remote',
      profileId: 'old',
      apiKey: 'test-only',
    })
  }
  await expect(downloadVideoContent('other', task)).rejects.toThrow('配置')
  await expect(downloadVideoContent('remote', task, 'https://other.invalid')).rejects.toThrow('结果地址无效')
  expect(desktopApiFetch).not.toHaveBeenCalled()
})

it.each([
  ['UNAUTHORIZED', '401'],
  ['VIDEO_TOO_LARGE', '128 MiB'],
  ['VIDEO_REDIRECT', '结果地址无效'],
  ['PROFILE_MISMATCH', '配置'],
  ['BAD_CONTENT', '不是视频文件'],
])('does not retry %s via a renderer URL', async (code, message) => {
  vi.stubGlobal('window', {
    workbench: {
      downloadH3: async () => {
        throw Error('private ' + code)
      },
    },
  })
  await expect(downloadVideoContent('remote', task)).rejects.toThrow(message)
  expect(desktopApiFetch).not.toHaveBeenCalled()
})

it('preserves third-party H3 requests', async () => {
  const resumeH3 = vi.fn()
  vi.stubGlobal('window', { workbench: { resumeH3 }, location: { protocol: 'app:' } })
  vi.mocked(desktopApiFetch).mockResolvedValueOnce(Response.json({ status: 'queued' }))
  const third = { ...task, apiProfile: { ...task.apiProfile!, baseUrl: 'https://other.invalid' } }
  expect(await pollVideoTask('remote', third)).toMatchObject({ status: 'queued' })
  expect(resumeH3).not.toHaveBeenCalled()
  expect(vi.mocked(desktopApiFetch).mock.calls[0][0]).toBe('https://other.invalid/v1/videos/remote')
})


const submit = {
  ...task, model:'MiniMax-H3',mode:'t2v',prompt:'test',
  params:{duration:6,resolution:'720p',aspectRatio:'16:9',n:1,audio:false},
  inputs:{refAudioIds:[],refImageIds:[],refVideoIds:[]},
} as VideoTaskRecord
function native(submitH3: ReturnType<typeof vi.fn>) {
  const cancelH3 = vi.fn(async () => {})
  vi.stubGlobal('window',{workbench:{submitH3,cancelH3},location:{protocol:'app:'}})
  return cancelH3
}

it('uses only native H3 with structured fields and no renderer URL or headers',async () => {
  const submitH3 = vi.fn(async () => ({remoteTaskId:'remote',status:'running'}))
  native(submitH3)
  expect(await submitVideoTask(submit)).toEqual({remoteTaskId:'remote',status:'running',recoverable:true})
  expect(submitH3).toHaveBeenCalledWith({localId:'local',profileId:'old',apiKey:'test-only',
    payload:{model:'MiniMax-H3',prompt:'test',seconds:6,metadata:{resolution:'720P',ratio:'16:9'}}})
  expect(desktopApiFetch).not.toHaveBeenCalled()
})

it('cancels an active native request without falling back to renderer fetch',async () => {
  const controller = new AbortController()
  const cancel = native(vi.fn(async () => {controller.abort(); throw Error('lost IPC')}))
  await expect(submitVideoTask(submit,controller.signal)).rejects.toThrow('H3_RESULT_UNKNOWN')
  expect(cancel).toHaveBeenCalledWith('local')
  expect(desktopApiFetch).not.toHaveBeenCalled()
})

it('keeps explicit rejection separate from unknown dispatch and never retries a broken bridge',async () => {
  const submitH3 = vi.fn().mockResolvedValueOnce({rejected:403}).mockRejectedValueOnce(Error('private'))
  native(submitH3)
  await expect(submitVideoTask(submit)).rejects.toThrow(/403/)
  await expect(submitVideoTask(submit)).rejects.toThrow('H3_RESULT_UNKNOWN')
  expect(desktopApiFetch).not.toHaveBeenCalled()
})

it('converts multipart files into transferable H3 fields',async () => {
  const submitH3 = vi.fn(async () => ({remoteTaskId:'job',status:'queued'}))
  native(submitH3)
  const { h3Adapter } = await import('./videoAdapters/h3')
  const form = new FormData()
  form.set('model','MiniMax-H3')
  form.set('prompt','test')
  form.set('seconds','6')
  form.set('metadata','{}')
  form.append('reference_audio',new File(['ab'],'clip.mp3',{type:'audio/mpeg'}))
  const build = vi.spyOn(h3Adapter,'buildSubmit').mockResolvedValueOnce({url:'ignored',init:{body:form}})
  try {
    await submitVideoTask(submit)
    expect(submitH3).toHaveBeenCalledWith(expect.objectContaining({
      files:[{field:'reference_audio',name:'clip.mp3',mime:'audio/mpeg',bytes:new Uint8Array([97,98])}],
    }))
  } finally { build.mockRestore() }
})

it('builds a workbench H3 request without legacy credentials and refuses fallback', async () => {
  const submitH3 = vi.fn().mockResolvedValueOnce({remoteTaskId:'remote',status:'queued',sealedH3:'v1:AAAA'})
  native(submitH3)
  const selected = {...submit,apiProfile:{...task.apiProfile!,profileId:'workbench',apiKey:''}}
  expect(await submitVideoTask(selected,undefined,'account')).toMatchObject({sealedH3:'v1:AAAA'})
  expect(submitH3.mock.calls[0][0]).toMatchObject({accountId:'account',profileId:'workbench'})
  expect(submitH3.mock.calls[0][0]).not.toHaveProperty('apiKey')
  submitH3.mockRejectedValueOnce(Error('STALE_PROFILE'))
  await expect(submitVideoTask(selected,undefined,'account')).rejects.toThrow(/重新选择/)
  vi.stubGlobal('window',{location:{protocol:'app:'}})
  await expect(submitVideoTask(submit,undefined,'account')).rejects.toThrow()
  expect(desktopApiFetch).not.toHaveBeenCalled()
})

it.each([
  ['grok-imagine-video-1.5', 'grok', 6], ['gemini-omni-flash-10s', 'omni', 10],
  ['sd2-933-3', 'sdMedia', 8], ['sd2-933-全', 'sdMedia', 14], ['sd2.5-10-全', 'sdMedia', 30],
] as const)('builds and recovers %s using only the account-bound bridge', async (model, adapter, duration) => {
  const submitH3 = vi.fn().mockResolvedValue({remoteTaskId:'remote', status:'queued', sealedH3:'v1:AAAA'})
  const resumeH3 = vi.fn().mockResolvedValue({status:'succeeded', progress:100})
  const downloadH3 = vi.fn().mockResolvedValue({bytes:new Uint8Array([1,2]), mime:'video/mp4'})
  vi.stubGlobal('window', {workbench:{submitH3, resumeH3, downloadH3}, location:{protocol:'app:'}})
  const row = {...submit, model, adapter, params:{...submit.params, duration}, workbench:{owner:'a', project:'p', task:'t'},
    apiProfile:{...submit.apiProfile!, profileId:'workbench', apiKey:''}}
  const result = await submitVideoTask(row, undefined, 'account')
  expect(submitH3).toHaveBeenCalledWith({localId:'local',profileId:'workbench',accountId:'account',
    payload:{model, prompt:'test', seconds:String(duration), resolution:'720p', aspect_ratio:'16:9'}})
  const pending = {...row, apiProfile:{...row.apiProfile, sealedH3:result.sealedH3}}
  await pollVideoTask('remote', pending)
  await downloadVideoContent('remote', pending)
  for (const method of [resumeH3, downloadH3]) {
    expect(method).toHaveBeenCalledWith({localId:'local',profileId:'workbench',remoteId:'remote',sealedH3:'v1:AAAA'})
  }
  await expect(submitVideoTask({...row, workbench:undefined},undefined,'account')).rejects.toThrow()
  expect(desktopApiFetch).not.toHaveBeenCalled()
})
