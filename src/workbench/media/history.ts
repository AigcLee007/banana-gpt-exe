import { ensureGalleryImageAsset } from '../../lib/videoAssetBridge'
import { getVideoAsset } from '../../lib/videoAssetDb'
import { getMedia, getMediaPoster } from '../../lib/videoDb'
import { resolveOwnedAsset, type AssetLink } from './assets'

// A pre-authorized link from the active project. Never scan other projects or copy blobs.
export async function restoreAssetMetadata(link: AssetLink, projectId: string, signal: AbortSignal) {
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
  const width = media?.width ?? asset.width
  const height = media?.height ?? asset.height
  const mime = media?.mime ?? asset.mime
  if (!width || !height || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 ||
    !mime.startsWith(image ? 'image/' : 'video/')) return null
  const duration = media?.duration ?? asset.duration
  const durationMs = !image && duration && duration > 0 ? Math.round(duration * 1000) : null
  const poster = image ? undefined : await getMediaPoster(storageId)
  if (!active()) return null
  return { assetId, storage, storageId, width, height, mime,
    durationMs: durationMs && Number.isSafeInteger(durationMs) ? durationMs : null,
    coverId: poster?.id === storageId && poster.blob.size ? storageId : null }
}
