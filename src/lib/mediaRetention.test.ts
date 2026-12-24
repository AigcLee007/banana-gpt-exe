// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { clearImages, deleteImage } from './db'
import { clearMedia, deleteMedia } from './videoDb'

afterEach(() => {
  Reflect.deleteProperty(window, 'desktopMayDeleteMedia')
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
