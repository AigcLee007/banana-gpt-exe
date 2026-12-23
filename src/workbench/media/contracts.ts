export type MediaProjection = {
  toolCallId: string
  mediaTaskId: string
  status: 'approval' | 'reserved' | 'submitting' | 'unknown' | 'polling'
    | 'saving' | 'done' | 'failed' | 'canceled' | 'needs_auth'
  assetIds: string[]
  estimatedCredits?: number
  progress?: number
}

export function canPublish(task: MediaProjection) {
  return task.status === 'done' && task.assetIds.length > 0
}
