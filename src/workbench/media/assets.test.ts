// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest'
import { createLocalAssetOwnership } from '../../lib/portalAssetOwnership'
import { resolveAsset, resolveOwnedAsset } from './assets'

const ref = { projectId: 'tea', assetId: 'a', storage: 'images' as const, storageId: 'h' }

afterEach(() => {
  Reflect.deleteProperty(window, '__AAP__')
  localStorage.clear()
})

it('rejects mismatched projects, unavailable grants, removed links and incomplete records', () => {
  expect(resolveAsset(ref, 'tea', true)).toEqual(['images', 'h'])
  expect(resolveAsset(ref, 'other', true)).toBeNull()
  expect(resolveAsset(ref, 'tea', false)).toBeNull()
  expect(resolveAsset({ ...ref, removedAt: 0 }, 'tea', true)).toBeNull()
  expect(resolveAsset({ ...ref, assetId: '' }, 'tea', true)).toBeNull()
  expect(resolveAsset({ ...ref, storageId: '  ' }, 'tea', true)).toBeNull()
  expect(resolveAsset({ ...ref, storage: 'other' as 'images' }, 'tea', true)).toBeNull()
})

it('checks the local owner separately for images and video, including a changed login', () => {
  const owners = createLocalAssetOwnership(localStorage, 'aap:studio-local-owner:')
  const media = { ...ref, storage: 'media' as const }
  owners.claim('image:h', 1)
  owners.claim('media:h', 2)
  Reflect.set(window, '__AAP__', { baseUrl: '/offline', userId: 1 })
  expect(resolveOwnedAsset(ref, 'tea')).toEqual(['images', 'h'])
  expect(resolveOwnedAsset(ref, 'other')).toBeNull()
  expect(resolveOwnedAsset(media, 'tea')).toBeNull()
  Reflect.set(window, '__AAP__', { baseUrl: '/offline', userId: 2 })
  expect(resolveOwnedAsset(ref, 'tea')).toBeNull()
  expect(resolveOwnedAsset(media, 'tea')).toEqual(['media', 'h'])
  localStorage.setItem('aap:studio-local-owner:media:h', 'invalid')
  expect(resolveOwnedAsset(media, 'tea')).toBeNull()
})
