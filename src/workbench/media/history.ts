import { createImageThumbnail, getImage, getStoredImageThumbnail } from '../../lib/db'
import { ensureGalleryImageAsset } from '../../lib/videoAssetBridge'
import { getVideoAsset } from '../../lib/videoAssetDb'
import { extractVideoPoster, getMedia, getMediaPoster, getVideoMetadata } from '../../lib/videoDb'
import { repairVideoIndex } from './repair'
import { resolveOwnedAsset, type AssetLink } from './assets'

const raster = /^image\/(?:png|jpeg|webp|gif|avif)$/i
function localImage(url: string) {
  return raster.test(/^data:([^;,]+);base64,/i.exec(url)?.[1] ?? '')
}

// Generate missing thumbnails in memory. Never overwrite a concurrently deleted original.
async function thumbnail(id: string, active: () => unknown) {
  const saved = await getStoredImageThumbnail(id)
  if (saved && localImage(saved.thumbnailDataUrl) && saved.width && saved.height) return saved
  if (!active()) return
  const image = await getImage(id)
  if (active() && image && localImage(image.dataUrl)) return createImageThumbnail(image.dataUrl)
}

// A pre-authorized link from the active project. Never scan other projects or copy blobs.
export async function restoreAssetMetadata(link: AssetLink, projectId: string, signal: AbortSignal, withPreview = false) {
  const active = () => !signal.aborted && resolveOwnedAsset(link, projectId)
  if (!active()) return null
  const { assetId, storage, storageId } = link
  const image = storage === 'images'
  // getVideoAsset normalizes old media rows, including rows without storageId.
  const asset = image ? await ensureGalleryImageAsset(storageId) : await getVideoAsset(storageId)
  if (!active() || !asset || asset.removedAt != null || asset.storage !== storage || asset.storageId !== storageId ||
    asset.type !== (image ? 'image' : 'video')) return null
  const media = image ? undefined : await getMedia(storageId)
  if (!image && (!media || !media.blob.size || media.id !== storageId || !active())) return null
  const thumb = image && (withPreview || !asset.width || !asset.height)
    ? await thumbnail(storageId, active).catch(() => undefined) : undefined
  const mime = media?.mime ?? asset.mime
  if (!mime.startsWith(image ? 'image/' : 'video/')) return null
  const decoded = media && (!media.width && !asset.width || !media.height && !asset.height || !media.duration && !asset.duration)
    ? await getVideoMetadata(media.blob) : undefined
  if (!active()) return null
  const width = media?.width ?? asset.width ?? thumb?.width ?? decoded?.width
  const height = media?.height ?? asset.height ?? thumb?.height ?? decoded?.height
  if (!width || !height || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) return null
  const duration = media?.duration ?? asset.duration ?? decoded?.duration
  const durationMs = !image && duration && duration > 0 ? Math.round(duration * 1000) : null
  const poster = image ? undefined : await getMediaPoster(storageId)
  if (!active()) return null
  let preview = image ? thumb?.thumbnailDataUrl : poster?.id === storageId && poster.blob.size && raster.test(poster.blob.type)
    ? poster.blob : undefined
  if (withPreview && media && (!preview || decoded)) {
    const generated = preview ? null : await extractVideoPoster(media.blob, 360)
    if (!active()) return null
    const seconds = duration && Number.isFinite(duration) && duration > 0 ? duration : undefined
    if (!await repairVideoIndex(media, { width, height, duration: seconds }, generated, active) || !active()) return null
    preview ??= generated?.blob
  }
  return { assetId, storage, storageId, width, height, mime, ...(withPreview && preview ? { preview } : {}),
    durationMs: durationMs && Number.isSafeInteger(durationMs) ? durationMs : null,
    coverId: poster?.id === storageId && poster.blob.size ? storageId : null }
}
