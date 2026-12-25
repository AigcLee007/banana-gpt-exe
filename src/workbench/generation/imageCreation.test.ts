import { afterEach, beforeEach, expect, it, vi } from 'vitest'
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

it.each(imageModels)('uses a single native request with the selected model %s', async model => {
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
