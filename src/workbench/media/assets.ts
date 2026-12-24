import { managedLocalAssetAllowed } from '../../lib/portalAssetOwnership'

export interface AssetLink {
  projectId: string
  assetId: string
  storage: 'images' | 'media'
  storageId: string
  removedAt?: number
}

// Pure projection of a validated project binding. Never accept a grant from a model or IPC payload.
export function resolveAsset(link: AssetLink, projectId: string, allowed: boolean) {
  if (allowed !== true || link.projectId !== projectId || link.removedAt != null) return null
  if (![projectId, link.assetId, link.storageId].every(id => typeof id === 'string' && id.trim())) return null
  if (link.storage !== 'images' && link.storage !== 'media') return null
  return [link.storage, link.storageId] as const
}

// Only for links already authorized by the main process for the active project.
export function resolveOwnedAsset(link: AssetLink, projectId: string) {
  const prefix = link.storage === 'images' ? 'image' : 'media'
  return resolveAsset(link, projectId, managedLocalAssetAllowed(`${prefix}:${link.storageId}`))
}
