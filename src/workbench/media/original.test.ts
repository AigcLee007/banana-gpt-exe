// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { getImage } from '../../lib/db'
import { getMedia } from '../../lib/videoDb'
import { getVideoAsset } from '../../lib/videoAssetDb'
import { readProjectOriginal } from './original'

vi.mock('../../lib/db', () => ({ getImage: vi.fn() }))
vi.mock('../../lib/videoDb', () => ({ getMedia: vi.fn() }))
vi.mock('../../lib/videoAssetDb', () => ({ getVideoAsset: vi.fn() }))
const link = { projectId: 'p', assetId: 'a', storageId: 'i', storage: 'images' } as const
const list = vi.fn()
const read = (signal = new AbortController().signal) => readProjectOriginal(link, list, signal)
afterEach(() => vi.resetAllMocks())

it('requires the exact active binding before reading any original', async () => {
  for (const change of [{ projectId: 'other' }, { storageId: 'other' }, { assetId: 'other' }, { removedAt: 0 }, { storage: 'media' }]) {
    list.mockResolvedValueOnce({ items: [{ ...link, ...change }] })
    expect(await read()).toBeNull()
  }
  expect(getImage).not.toHaveBeenCalled()
  expect(getMedia).not.toHaveBeenCalled()
})

it('withholds the image on removal, changed binding, cancellation or external content', async () => {
  const dataUrl = 'data:image/png;base64,AA=='
  list.mockResolvedValue({ items: [link] })
  const asset = { ...link, type: 'image' }
  const index = vi.mocked(getVideoAsset) as ReturnType<typeof vi.fn>
  index.mockResolvedValue(asset)
  const image = vi.mocked(getImage) as ReturnType<typeof vi.fn>
  image.mockResolvedValue({ id: 'i', dataUrl })
  expect(await read()).toBe(dataUrl)
  list.mockResolvedValueOnce({ items: [link] }).mockResolvedValueOnce({ items: [] })
  expect(await read()).toBeNull()
  index.mockResolvedValueOnce({ ...asset, removedAt: 1 })
  expect(await read()).toBeNull()
  for (const src of ['https://invalid.example/image', 'data:image/svg+xml;base64,AA==']) {
    image.mockResolvedValueOnce({ id: 'i', dataUrl: src })
    expect(await read()).toBeNull()
  }
  const controller = new AbortController()
  image.mockImplementationOnce(async () => { controller.abort(); return { id: 'i', dataUrl } })
  expect(await read(controller.signal)).toBeNull()
})

it('only returns a nonempty local video with the expected source id', async () => {
  const clip = { ...link, storage: 'media' } as const
  const blob = new Blob(['video'], { type: 'video/webm' })
  list.mockResolvedValue({ items: [clip] })
  const index = vi.mocked(getVideoAsset) as ReturnType<typeof vi.fn>
  index.mockResolvedValue({ ...clip, type: 'video' })
  const media = vi.mocked(getMedia) as ReturnType<typeof vi.fn>
  media.mockResolvedValueOnce({ id: 'other', blob })
    .mockResolvedValueOnce({ id: 'i', blob: new Blob(['content'], { type: 'text/html' }) })
    .mockResolvedValueOnce({ id: 'i', blob: new Blob([], { type: 'video/webm' }) })
    .mockResolvedValueOnce({ id: 'i', blob })
  const open = () => readProjectOriginal(clip, list, new AbortController().signal)
  for (let i = 0; i < 3; i++) expect(await open()).toBeNull()
  expect(await open()).toBe(blob)
})
