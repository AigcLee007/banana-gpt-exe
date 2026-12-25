import { dbTransaction } from '../../lib/db'
import { withDesktopWork } from '../../lib/desktopWorkActivity'
import { createLocalId } from '../../lib/localId'
import { claimManagedLocalAsset } from '../../lib/portalAssetOwnership'
import { getVideoMetadata } from '../../lib/videoDb'
import type { VideoAssetRecord } from '../../lib/videoAssetTypes'
import type { MediaRecord } from '../../lib/videoTypes'

// Explicit local save only. The clip and its library entry must survive or fail together.
export function storeClip(blob: Blob, signal: AbortSignal) {
  return withDesktopWork(async () => {
    const {width,height,duration} = await getVideoMetadata(blob)
    if (signal.aborted) return
    if (!width || !height || !duration || blob.type !== 'video/webm' || !blob.size)
      throw new Error('未能读取短片，请重新导出。')
    const id = createLocalId()
    const now = Date.now()
    const filename = `本机短片-${now}.webm`
    const metadata = { id, width, height, duration, mime:blob.type, size:blob.size, source:'generated' } as const
    claimManagedLocalAsset(`media:${id}`)
    await dbTransaction(['media','videoAssets'],'readwrite',([media,assets]) => {
      if (signal.aborted) { media.transaction.abort(); return }
      media.add({...metadata, blob, filename, uploadedAt:now} satisfies MediaRecord)
      assets.add({...metadata, type:'video', displayName:filename, categoryId:null, storage:'media',
        storageId:id, createdAt:now, updatedAt:now} satisfies VideoAssetRecord)
    })
  })
}
