import {withinLimit,workbenchImageEstimate} from './approval'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createRequire } from 'node:module'
import { storeImage } from '../../lib/db'
import { sunburstModels } from '../../lib/nativeImage'
import { createImages, imageModels, tiers } from './imageCreation'
import { imageHistory, imageKey, retainCreationImages, type ImagePlan, type ImageRun } from './imageHistory'

vi.mock('../../lib/db', () => ({ storeImage: vi.fn(async (_url, source) => source === 'upload' ? 'ref' : 'result') }))
vi.mock('../../lib/videoAssetBridge', () => ({ ensureGalleryImageAsset: vi.fn(async () => ({})) }))
const bridge = {
  imageAccount: vi.fn(async () => ({ accountId: 'test-id', mask: '1234' })),
  listProjectAssets: vi.fn(async () => ({ items: [], more: false })),
  submitImage: vi.fn(async (_job: {fields:Record<string, unknown>}) => ({ partial: false, b64: 'YQ==' })),
  cancelImage: vi.fn(async () => {}),
  previewLocalAsset: vi.fn(async () => ({ digest: 'digest' })),
  bindProjectAsset: vi.fn(async () => ({ added: true })),
}
const scope = { task: 't', session: 's', project: 'p', owner: 'a' }
const plan: ImagePlan = { model: 'gpt-image-2', ratio: '16:9', tier: '2K', prompt: 'sunrise', count: 1 }
const save = vi.fn((_row: ImageRun) => {})
let controller: AbortController
const submit = (patch: Partial<ImagePlan> = {}, refs: string[] = []) => createImages(scope, { ...plan, ...patch }, refs,
  'test-id', controller.signal, save, vi.fn())
beforeEach(() => {
  vi.stubGlobal('window', { workbench: bridge })
  controller = new AbortController()
})
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })

const main = createRequire(import.meta.url)('../../../electron/workbench/imageSubmit.cjs')
it.each(['gemini-nano-banana-3','gemini-nano-banana-3-offical'])('sends and retains advanced options for %s', async model => {
  const options = { model, thinking: 'LOW', googleSearch: true, transparent: true, layers: true } as const
  await submit(options)
  expect(save).toHaveBeenLastCalledWith(expect.objectContaining(options))
  const request = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({ candidates: [{ content: { parts: [{ inlineData: { data: 'YQ==' } }] } }] }))
  const api = main.createImages(request, controller.signal, () => 'offline')
  await api.submitImage(bridge.submitImage.mock.calls[0][0])
  expect(JSON.parse(String(request.mock.calls[0][1].body))).toMatchObject({
    tools: [{ googleSearch: {} }], transparentBackground: true, background: 'transparent',
    generationConfig: { thinkingConfig: { thinkingLevel: 'minimal' } },
    layer_decomposition: true, layer_decomposition_options: {},
  })
  await expect(submit({ ...options, tier: '8K' })).rejects.toThrow('请核对')
  await expect(submit({ ...options, model: 'gemini-3-pro-image-preview' })).rejects.toThrow('请核对')
  expect(bridge.submitImage).toHaveBeenCalledOnce()
})

it.each(sunburstModels)('checks %s against the main process before posting to the fixed site', async model => {
  const options = model.endsWith('-1k') ? { format: 'webp', complexity: 'high', compression: 73, moderation: 'low' } as const : {}
  const quality = model.includes('2.6') || model.endsWith('official') ? 'max' : 'high'
  await submit({ model, tier: tiers(model)[0], quality, ...options })
  const request = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ data: [{ b64_json: 'YQ==' }] }))
  const api = main.createImages(request, controller.signal, () => 'offline')
  const job = bridge.submitImage.mock.calls[0][0]
  for (const unsupported of [{ output_format: 'svg' }, { output_compression: 101 }, { complexity: 'max' }]) {
    await expect(api.submitImage({ ...job, fields: { ...job.fields, ...unsupported } })).rejects.toThrow('BAD_REQUEST')
  }
  await api.submitImage(job)
  expect(request).toHaveBeenCalledOnce()
  expect(request.mock.calls[0][0]).toBe('https://vip.aittco.com/v1/images/generations')
  const payload = JSON.parse(String(request.mock.calls[0][1].body))
  expect(payload).toMatchObject({ model, quality, response_format: 'b64_json' })
  if (model.endsWith('-1k')) {
    expect(payload).toMatchObject({ complexity: 'high', output_format: 'webp', output_compression: 73, moderation: 'low' })
    expect(storeImage).toHaveBeenCalledWith('data:image/webp;base64,YQ==','generated',expect.anything())
  }
})

it('keeps JPEG options in the 1K edit form and rejects unsupported combinations before billing', async () => {
  const model = 'gpt-image-2.6-sunburst-1k'
  const request = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ data: [{ b64_json: 'YQ==' }] }))
  const api = main.createImages(request, controller.signal, () => 'offline')
  await expect(submit({ model, tier: '2K' })).rejects.toThrow('请核对')
  await expect(submit({ quality: 'max' })).rejects.toThrow('请核对')
  await expect(submit({ model, tier: '1K', format: 'png', compression: 0 })).rejects.toThrow('请核对')
  await submit({ model, tier: '1K', format: 'jpeg', compression: 0 }, ['data:image/png;base64,YQ=='])
  expect(bridge.submitImage).toHaveBeenCalledOnce()
  await api.submitImage(bridge.submitImage.mock.calls[0][0])
  const [url, init] = request.mock.calls[0]
  expect(url).toBe('https://vip.aittco.com/v1/images/edits')
  expect((init.body as FormData).get('output_compression')).toBe('0')
  expect((init.body as FormData).get('output_format')).toBe('jpeg')
})

it.each(imageModels)('uses a single native request with the selected model %s', async model => {
  if(model.startsWith('Midjourney')) bridge.submitImage.mockResolvedValueOnce({partial:false,b64:'YQ==',...{images:[{mime:'image/png',b64:'YQ=='}]}})
  await submit({ model, tier: tiers(model)[0] })
  expect(bridge.submitImage).toHaveBeenCalledTimes(1)
  expect(bridge.submitImage.mock.calls[0][0]).toMatchObject({ accountId: 'test-id', fields: { model } })
  expect(bridge.bindProjectAsset).toHaveBeenCalledWith('s', 't', 'p', 'images', 'result', 'digest')
  expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'done', completed: 1, unbound: [] }))
  expect(JSON.stringify(save.mock.calls)).not.toContain('test-id')
})

it('keeps both references, a completed result and local retry when binding and next request fail', async () => {
  bridge.bindProjectAsset.mockRejectedValueOnce(Error())
  bridge.submitImage.mockResolvedValueOnce({ partial: false, b64: 'YQ==' }).mockRejectedValueOnce(Error())
  await expect(submit({ model: 'nano-banana-pro', count: 3 }, ['data:image/png;base64,YQ==', 'data:image/png;base64,Yg=='])).rejects.toThrow('图片请求中断')
  expect(bridge.submitImage).toHaveBeenCalledTimes(2)
  expect(bridge.submitImage.mock.calls[0][0].fields).toMatchObject({ ratio: '16:9', tier: '2K', images: expect.any(Array) })
  expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'failed', completed: 1, refs: ['ref','ref'], unbound: ['result'] }))
})
it('rejects stale accounts before submission and forwards cancellation without retry', async () => {
  bridge.imageAccount.mockResolvedValueOnce({ accountId: 'new', mask: '1234' })
  await expect(submit()).rejects.toThrow('账户已变更')
  expect(bridge.submitImage).not.toHaveBeenCalled()
  bridge.submitImage.mockImplementationOnce(async () => { controller.abort(); throw Error() })
  await expect(submit({ count: 4 })).rejects.toThrow()
  expect(bridge.cancelImage).toHaveBeenCalledOnce()
  expect(bridge.submitImage).toHaveBeenCalledOnce()
  expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'cancelled' }))
})
it('restores interrupted metadata only under the same owner and project and retains original IDs', () => {
  const key = imageKey(scope)
  const row = { ...plan, id: 'i', refs: ['ref'], maskId: 'mask', outputs: ['out'], unbound: [], status: 'running', completed: 0 }
  vi.stubGlobal('localStorage', { length: 1, key: () => key, getItem: (k: string) => k === key ? JSON.stringify([row]) : null })
  expect(imageHistory(key)).toEqual([{ ...row, status: 'interrupted' }])
  expect(imageHistory(imageKey({ ...scope, owner: 'b' }))).toEqual([])
  expect(imageHistory(imageKey({ ...scope, project: 'other' }))).toEqual([])
  const retained = new Set<string>()
  expect(retainCreationImages(retained)).toBe(true)
  expect([...retained]).toEqual(['ref','out','mask'])
})

it('records the originating step and time without storing launch data', async () => {
  const launch = { prompt: 'original private text', nonce: 'n', stepId: 'step-5' }
  await createImages({ ...scope, launch }, plan, [], 'test-id', controller.signal, save, vi.fn())
  expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ stepId: 'step-5', createdAt: expect.any(Number) }))
  expect(JSON.stringify(save.mock.calls)).not.toContain(launch.prompt)
})

it('passes only supported quality values and rejects masks without a compatible primary reference', async () => {
  await submit({ quality: 'high' })
  expect(bridge.submitImage.mock.calls[0][0].fields).toMatchObject({ quality: 'high', output_format: 'png' })
  await expect(submit({ model: 'nano-banana-pro', quality: 'medium' })).rejects.toThrow('请核对')
  for (const [model, refs] of [['gpt-image-2', []], ['nano-banana-pro', ['data:image/png;base64,YQ==']]] as const) {
    await expect(createImages(scope, { ...plan, model }, [...refs], 'test-id', controller.signal, save, vi.fn(),
      'data:image/png;base64,YQ==')).rejects.toThrow('请核对')
  }
  expect(bridge.submitImage).toHaveBeenCalledOnce()
})

it('records an unresolved attempt before transport and does not repeat after a dropped response', async()=>{
  bridge.submitImage.mockImplementationOnce(async()=>{
    expect(save.mock.calls.at(-1)?.[0].submitting).toBe(true)
    throw Error('network')
  })
  await expect(submit({count:2})).rejects.toThrow()
  expect(bridge.submitImage).toHaveBeenCalledTimes(1)
  expect(save.mock.calls.at(-1)?.[0]).toMatchObject({submitting:true,status:'failed',completed:0})
})
it('keeps the completed part of a batch and blocks the next create when offline',async()=>{
  vi.stubGlobal('navigator',{onLine:true})
  bridge.submitImage.mockImplementationOnce(async()=>{
    vi.stubGlobal('navigator',{onLine:false})
    return {partial:false,b64:'YQ=='}
  })
  await expect(submit({count:2})).rejects.toThrow()
  expect(bridge.submitImage).toHaveBeenCalledTimes(1)
  expect(save.mock.calls.at(-1)?.[0]).toMatchObject({submitting:false,completed:1,outputs:['result']})
})

it('checks the entire estimate at millipoint precision and rejects unknown limited orders',()=>{
  expect(withinLimit(0.1+0.2,'0.300')).toBe(true)
  expect(withinLimit(workbenchImageEstimate('gpt-image-2','1K'),'3.7')).toBe(false)
  expect(withinLimit(2.001,'2')).toBe(false)
  expect(withinLimit(undefined,'10')).toBe(false)
  expect(withinLimit(1,'2e3')).toBe(false)
})
