import type { GeminiAspectRatio, GeminiImageSize } from '../../lib/geminiImageSizing'
import type { CreationProps } from './types'
import type { TaskParams } from '../../types'

export type ImagePlan = {
  prompt: string, model: string, ratio: GeminiAspectRatio | 'auto', tier: GeminiImageSize | '1.5K', count: number,
  version?: string
  quality?: TaskParams['quality']
  thinking?: TaskParams['nanoBanana3ThinkingLevel']
  googleSearch?: boolean
  transparent?: boolean
  layers?: boolean
  format?: 'png' | 'jpeg' | 'webp'
  compression?: number
  complexity?: TaskParams['complexity']
  moderation?: TaskParams['moderation']
}
export type ImageRun = ImagePlan & {
  id: string, refs: string[], outputs: string[], completed: number, maskId?: string,
  submitting?: boolean; estimatedCredits?: number
  archived?: boolean
  remote?: string, stepId?: string, createdAt?: number,
  status: 'pending' | 'running' | 'done' | 'failed' | 'cancelled' | 'interrupted', unbound: string[]
}
const prefix = 'atstudio.image.history.v1:'
export const imageKey = ({ owner, project }: Pick<CreationProps, 'owner' | 'project'>) => prefix + JSON.stringify([owner, project])

export function imageHistory(key: string, live: readonly (string|undefined)[] = []): ImageRun[] {
  const rows = JSON.parse(localStorage.getItem(key) || '[]') as ImageRun[]
  return rows.filter(row => typeof row?.prompt === 'string' && typeof row.model === 'string' &&
    [row.refs, row.outputs, row.unbound].every(ids => Array.isArray(ids) && ids.every(id => typeof id === 'string')))
    .map(row => row.status === 'running' && !live.includes(row.id) ? { ...row, status: 'interrupted' } : row)
}

// The classic gallery also garbage-collects the shared, content-addressed originals.
export function retainCreationImages(ids: Set<string>) {
  try {
    if (typeof localStorage === 'undefined') return true
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key?.startsWith(prefix)) {
        for (const run of imageHistory(key)) {
          for (const id of [...run.refs, ...run.outputs]) ids.add(id)
          if (run.maskId) ids.add(run.maskId)
        }
      }
    }
    return true
  } catch {
    return false
  }
}
