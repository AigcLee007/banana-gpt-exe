import type { GeminiAspectRatio, GeminiImageSize } from '../../lib/geminiImageSizing'
import type { CreationProps } from './types'

export type ImagePlan = {
  prompt: string, model: string, ratio: GeminiAspectRatio, tier: GeminiImageSize, count: number,
  quality?: 'auto' | 'low' | 'medium' | 'high'
}
export type ImageRun = ImagePlan & {
  id: string, refs: string[], outputs: string[], completed: number, maskId?: string,
  stepId?: string, createdAt?: number,
  status: 'running' | 'done' | 'failed' | 'cancelled' | 'interrupted', unbound: string[]
}
const prefix = 'atstudio.image.history.v1:'
export const imageKey = ({ owner, project }: Pick<CreationProps, 'owner' | 'project'>) => prefix + JSON.stringify([owner, project])

export function imageHistory(key: string): ImageRun[] {
  const rows = JSON.parse(localStorage.getItem(key) || '[]') as ImageRun[]
  return rows.filter(row => typeof row?.prompt === 'string' && typeof row.model === 'string' &&
    [row.refs, row.outputs, row.unbound].every(ids => Array.isArray(ids) && ids.every(id => typeof id === 'string')))
    .map(row => row.status === 'running' ? { ...row, status: 'interrupted' } : row)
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
