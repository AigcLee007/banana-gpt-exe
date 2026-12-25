import { dbTransaction } from '../../lib/db'
import type { MediaRecord } from '../../lib/videoTypes'
import type { VideoAssetRecord } from '../../lib/videoAssetTypes'

// Only after a successful project bind. Merely browsing must never populate the library.
export async function indexBoundVideo({ id, width, height, durationMs, digest }: {
  id: string, width: number, height: number, durationMs: number | null, digest: string
}) {
  const allowed = () => localStorage.getItem(`aap:studio-local-owner:media:${id}`) === null
  if (!durationMs || !allowed() || await dbTransaction('videoAssets', 'readonly', store => store.get(id))) return
  const original = await dbTransaction<MediaRecord | undefined>('media', 'readonly', store => store.get(id))
  if (!original || original.id !== id || !original.blob.size || original.size !== original.blob.size ||
    original.blob.type !== original.mime || !/^video\/(webm|mp4|quicktime|ogg)$/.test(original.mime)) return
  const hash = await crypto.subtle.digest('SHA-256', await original.blob.arrayBuffer())
  if (Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('') !== digest) return
  await dbTransaction(['media', 'videoAssets'], 'readwrite', ([media, assets]) => {
    const source = media.get(id)
    const index = assets.get(id)
    index.onsuccess = () => {
      const row = source.result
      if (!allowed() || index.result || row?.id !== id || row.removedAt != null || row.mime !== original.mime ||
        row.blob.type !== row.mime || row.size !== original.size || row.blob.size !== row.size ||
        row.uploadedAt !== original.uploadedAt || row.hash !== original.hash) return
      assets.add({ id, type: 'video', storage: 'media', storageId: id, displayName: row.filename || '本机视频',
        categoryId: null, createdAt: row.uploadedAt ?? Date.now(), updatedAt: Date.now(), source: row.source ?? 'upload',
        width, height, duration: durationMs / 1000, mime: row.mime, size: row.size } satisfies VideoAssetRecord)
    }
  })
}
