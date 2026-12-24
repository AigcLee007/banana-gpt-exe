import { dbTransaction } from '../../lib/db'
import type { MediaRecord, MediaPosterRecord } from '../../lib/videoTypes'
import type { VideoAssetRecord } from '../../lib/videoAssetTypes'

// Only repair a stable, still-owned source. Never write back a stale copy of the media blob.
export async function repairVideoIndex(original: MediaRecord, dimensions: { width: number, height: number, duration?: number },
  poster: Omit<MediaPosterRecord, 'id'> | null, active: () => unknown) {
  const { id } = original
  let valid = false
  await dbTransaction(['media', 'videoAssets', 'mediaPosters'], 'readwrite', ([media, assets, posters]) => {
    const source = media.get(id)
    const record = assets.get(id)
    const cover = posters.get(id)
    cover.onsuccess = () => {
      const current: MediaRecord | undefined = source.result
      const row: VideoAssetRecord | undefined = record.result
      if (!current || !row || !active() || row.removedAt != null || row.type !== 'video' ||
        (row.storage && row.storage !== 'media') || (row.storageId && row.storageId !== id) ||
        current.uploadedAt !== original.uploadedAt || current.mime !== original.mime ||
        current.hash !== original.hash || current.blob.size !== original.blob.size) return
      valid = true
      if (!Number.isSafeInteger(original.uploadedAt) || original.size !== original.blob.size) return
      if (!row.width || !row.height || (!row.duration && dimensions.duration)) {
        const next = { ...row, width: row.width ?? dimensions.width, height: row.height ?? dimensions.height }
        if (row.duration == null && dimensions.duration) next.duration = dimensions.duration
        assets.put(next)
      }
      if (!cover.result && poster) posters.add({ ...poster, id })
    }
  })
  return valid
}
