import { expect, test } from '@playwright/test'

test('reads historical gallery, legacy video and poster metadata from IndexedDB without copying media', async ({ page }) => {
  await page.goto('/e2e/workbench/preview.html')
  const result = await page.evaluate(async () => {
    const load = (path: string) => import(path)
    const db = await load('/src/lib/db.ts')
    const video = await load('/src/lib/videoDb.ts')
    const library = await load('/src/lib/videoAssetDb.ts')
    const { restoreAssetMetadata } = await load('/src/workbench/media/history.ts')
    const controller = new AbortController()
    const image = { projectId: 'p', assetId: 'i', storage: 'images', storageId: 'g' }
    const clip = { projectId: 'p', assetId: 'v', storage: 'media', storageId: 'm' }
    const read = (link: typeof image, project = 'p') => restoreAssetMetadata(link, project, controller.signal)
    const canvas = document.createElement('canvas')
    await db.putImage({ id: 'g', dataUrl: canvas.toDataURL(), width: canvas.width, height: canvas.height, source: 'generated' })
    const denied = await read(image, 'other')
    const before = await library.getAllVideoAssets()
    const gallery = await read(image)
    await library.putVideoAsset({ id: 'm', type: 'video', mime: 'video/mp4' })
    const missing = await read(clip)
    await video.putMedia({ id: 'm', blob: new Blob(['fixture']), width: 320, height: 180, duration: 1.25, mime: 'video/mp4' })
    const noCover = await read(clip)
    await video.putMediaPoster({ id: 'm', blob: new Blob(['poster']) })
    const withCover = await read(clip)
    await library.removeVideoAssetFromLibrary('m')
    await library.removeVideoAssetFromLibrary('image:g')
    const removed = [await read(image), await read(clip)]
    controller.abort()
    return { denied, before, gallery, missing, noCover, withCover, removed,
      sources: (await video.getAllMedia()).length, images: (await db.getAllImageIds()).length }
  })
  expect(result).toMatchObject({ denied: null, before: [], missing: null, removed: [null, null], sources: 1, images: 1,
    gallery: { storageId: 'g', width: 300, height: 150, mime: 'image/png' }, noCover: { coverId: null },
    withCover: { storageId: 'm', durationMs: 1250, coverId: 'm', width: 320, height: 180 } })
})

test('video repair preserves later edits, replacement sources and library exclusions', async ({ page }) => {
  await page.goto('/e2e/workbench/preview.html')
  const result = await page.evaluate(async () => {
    const load = (path: string) => import(path)
    const video = await load('/src/lib/videoDb.ts')
    const library = await load('/src/lib/videoAssetDb.ts')
    const { repairVideoIndex } = await load('/src/workbench/media/repair.ts')
    const id = 'clip'
    const source = { id, blob: new Blob(['abc']), size: 3, uploadedAt: 123, mime: 'video/webm' }
    await video.putMedia(source)
    await library.putVideoAsset({ id, type: 'video', width: 300, displayName: '保留名称' })
    await video.putMediaPoster({ id, blob: new Blob(['original']) })
    const repair = (active = true) => repairVideoIndex(source, { width: 400, height: 150 },
      { width: 100, height: 50, blob: new Blob(['new']) }, () => active)
    const canceled = await repair(false)
    const updated = await repair()
    const row = await library.getVideoAsset(id)
    await video.putMedia({ ...source, uploadedAt: 124 })
    const changed = await repair()
    await video.putMedia(source)
    await library.removeVideoAssetFromLibrary(id)
    const removed = await repair()
    await library.deleteVideoAsset(id)
    const gone = await repair()
    return { canceled, updated, changed, removed, gone, row, poster: await (await video.getMediaPoster(id)).blob.text(),
      count: (await library.getAllVideoAssets()).length }
  })
  expect(result).toMatchObject({ canceled: false, updated: true, changed: false, removed: false, gone: false,
    row: { width: 300, height: 150, displayName: '保留名称' }, poster: 'original', count: 0 })
})
