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

it.each(['lost', 'invalid', 'gateway', 'unsafe-id', 'timeout'])(
  'treats %s after H3 dispatch as unconfirmed without retrying',
  async (kind) => {
    vi.stubGlobal('window', { workbench: {}, location: { protocol: 'app:' } })
    const submit = {
      ...task,
      model: 'MiniMax-H3',
      mode: 't2v',
      prompt: 'test',
      params: { duration: 6, resolution: '720p', aspectRatio: '16:9', n: 1, audio: false },
      inputs: { refAudioIds: [], refImageIds: [], refVideoIds: [] },
    } as VideoTaskRecord
    if (kind === 'lost') vi.mocked(desktopApiFetch).mockRejectedValueOnce(Error('private'))
    else
      vi.mocked(desktopApiFetch).mockResolvedValueOnce(
        Response.json(
          { id: kind === 'unsafe-id' ? '../bad' : undefined },
          { status: kind === 'gateway' ? 502 : kind === 'timeout' ? 408 : 200 },
        ),
      )
    await expect(submitVideoTask(submit)).rejects.toThrow('H3_RESULT_UNKNOWN')
    expect(desktopApiFetch).toHaveBeenCalledOnce()
  },
)
