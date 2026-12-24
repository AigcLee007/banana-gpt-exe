// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { withMediaDeletion } from './mediaRetention'
import { clearImages, deleteImage } from './db'
import { clearMedia, deleteMedia } from './videoDb'

afterEach(() => {
  Reflect.deleteProperty(window, 'desktopMayDeleteMedia')
  Reflect.deleteProperty(window, 'desktopMediaDeletion')
  vi.restoreAllMocks()
})

it('keeps protected images, media and posters before opening a deletion transaction', async () => {
  const guard = vi.fn().mockResolvedValue(false)
  Reflect.set(window, 'desktopMayDeleteMedia', guard)
  await deleteImage('i')
  await deleteMedia('v')
  await expect(clearImages()).rejects.toThrow('已保留图片')
  await expect(clearMedia()).rejects.toThrow('已保留视频')
  expect(guard.mock.calls).toEqual([['images', 'i'], ['media', 'v'], ['images', null], ['media', null]])
})

it('keeps orphan cleanup running on index failure and warns without logging the source', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  Reflect.set(window, 'desktopMayDeleteMedia', vi.fn().mockRejectedValue(Error('private')))
  await deleteImage('private')
  await deleteMedia('private')
  expect(warn).toHaveBeenCalledTimes(2)
  expect(JSON.stringify(warn.mock.calls)).not.toContain('private')
})

it('holds the token until the write settles and preserves the original failure', async () => {
  const finish = vi.fn().mockResolvedValue(true)
  const begin = vi.fn().mockResolvedValue('owned')
  Reflect.set(window, 'desktopMediaDeletion', { begin, finish })
  let complete!: () => void
  const pending = withMediaDeletion('images', 'i', () => new Promise(resolve => { complete = () => resolve(undefined) }))
  await Promise.resolve()
  expect(finish).not.toHaveBeenCalled()
  complete()
  await pending
  expect(finish).toHaveBeenCalledWith('owned')
  await expect(withMediaDeletion('media', null, async () => { throw Error('aborted') })).rejects.toThrow('aborted')
  expect(finish).toHaveBeenCalledTimes(2)
})

it('never starts a write or releases another operation when the desktop denies deletion', async () => {
  const finish = vi.fn()
  const begin = vi.fn().mockResolvedValue(null)
  Reflect.set(window, 'desktopMediaDeletion', { begin, finish })
  await deleteImage('i')
  await deleteMedia('v')
  await expect(clearImages()).rejects.toThrow('已保留图片')
  await expect(clearMedia()).rejects.toThrow('已保留视频')
  expect(begin.mock.calls).toEqual([['images', 'i'], ['media', 'v'], ['images', null], ['media', null]])
  expect(finish).not.toHaveBeenCalled()
})
