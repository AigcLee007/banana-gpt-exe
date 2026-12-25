import { getImage } from '../../lib/db'
import { getMedia } from '../../lib/videoDb'
import { getVideoAsset } from '../../lib/videoAssetDb'
import { imageAssetId } from '../../lib/videoAssetBridge'
import { resolveOwnedAsset, type AssetLink } from './assets'

// Reuse only an existing local original. A stale page or failed recheck cannot grant access.
export async function readProjectOriginal(link: AssetLink, list: () => Promise<{ items: AssetLink[] }>, signal: AbortSignal) {
  const { projectId, assetId, storage, storageId } = link
  async function bound() {
    if (signal.aborted) return false
    const { items } = await list()
    return !signal.aborted && items.some(item => item.assetId === assetId && item.storage === storage &&
      item.storageId === storageId && resolveOwnedAsset(item, projectId))
  }
  if (!await bound()) return null
  const image = storage === 'images'
  const index = await getVideoAsset(image ? imageAssetId(storageId) : storageId)
  if (signal.aborted || !index || index.removedAt != null || index.storage !== storage ||
      index.storageId !== storageId || index.type !== (image ? 'image' : 'video')) return null
  let original: string | Blob
  if (image) {
    const row = await getImage(storageId)
    if (!row || row.id !== storageId || !/^data:image\/(png|jpeg|webp|gif|avif);base64,/i.test(row.dataUrl)) return null
    original = row.dataUrl
  } else {
    const row = await getMedia(storageId)
    if (!row || row.id !== storageId || !row.blob.size || !/^video\/(mp4|webm|quicktime|ogg)(;|$)/i.test(row.blob.type)) return null
    original = row.blob
  }
  return await bound() ? original : null
}
