import { workbenchVideoModel } from '../../lib/videoModels'
import { isSiteUrl } from './migrateCredentials'
import type { WorkbenchBridge } from './contracts'

export type H3Candidate = { id: string; createdAt: number; encrypted?: true; needsAuth?: true }
function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(value)
}

export function isProjectVideoRoute(task: unknown) {
  if (!isRecord(task) || !isRecord(task.workbench) || !isRecord(task.apiProfile) ||
      task.apiProfile.profileId !== 'workbench' || task.apiProfile.apiKey !== '') return false
  const model = workbenchVideoModel(task.model)
  return !!model && model.adapter === task.adapter
}

function h3Snapshot(task: unknown) {
  if (
    !isRecord(task) ||
    (task.adapter !== 'h3' && !isProjectVideoRoute(task)) ||
    task.recoverable === false ||
    (task.status !== 'queued' && task.status !== 'running')
  )
    return
  const profile = task.apiProfile
  if (
    !isRecord(profile) ||
    !isSiteUrl(profile.baseUrl) ||
    !validId(profile.profileId) ||
    profile.profileId === 'portal-managed' ||
    (task.apiProfileId != null && task.apiProfileId !== profile.profileId) ||
    !validId(task.id) ||
    !validId(task.remoteTaskId) ||
    typeof profile.apiKey !== 'string'
  )
    return
  const ids = { localId: task.id, remoteId: task.remoteTaskId, profileId: profile.profileId }
  return { ids, profile }
}

export function h3AuthorizationTarget(task: unknown) {
  const row = h3Snapshot(task)
  if (row?.profile.needsH3Auth === true && row.profile.apiKey === '') return row.ids
}

export function eligibleH3(task: unknown) {
  const row = h3Snapshot(task)
  if (!row || row.profile.needsH3Auth) return
  const { ids, profile } = row
  if (typeof profile.apiKey !== 'string') return
  if (profile.sealedH3 !== undefined) {
    if (profile.apiKey !== '' || typeof profile.sealedH3 !== 'string' ||
        profile.sealedH3.length > 32768 || !/^v1:[A-Za-z0-9+/]+=*$/.test(profile.sealedH3)) return
    return { ...ids, sealedH3: profile.sealedH3 }
  }
  if (/^[!-~]{1,8192}$/.test(profile.apiKey.trim())) return { ...ids, apiKey: profile.apiKey.trim() }
}

export async function queryH3(id: string, bridge: Pick<WorkbenchBridge, 'pollH3'>) {
  const { getVideoTask } = await import('../../lib/videoDb')
  const task = eligibleH3(await getVideoTask(id))
  if (!task || task.localId !== id) throw Error('TASK_CHANGED')
  return bridge.pollH3(task)
}

const DB_NAME = 'gpt-image-playground'
const STORE = 'videoTasks'

type VideoAudit = {
  total: number
  withKey: number
  pendingWithKey: number
  unreadable: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function countTask(result: VideoAudit, task: unknown) {
  result.total++
  if (!isRecord(task)) {
    result.unreadable++
    return
  }
  const profile = task.apiProfile
  if (profile == null) return
  if (!isRecord(profile) || typeof profile.apiKey !== 'string') {
    result.unreadable++
    return
  }
  if (!profile.apiKey.trim()) return
  result.withKey++
  if (task.status === 'queued' || task.status === 'running' || task.processing === true) {
    result.pendingWithKey++
  } else if (task.status !== 'done' && task.status !== 'error' && task.status !== 'canceled') {
    result.unreadable++
  }
}

// The normal application opener upgrades the schema. Audit only an existing database.
function openExisting(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME)
    request.onupgradeneeded = () => request.transaction?.abort()
    request.onerror = () => reject()
    request.onsuccess = () => resolve(request.result)
  })
}

function scan(db: IDBDatabase, result: VideoAudit, offer?: (item: H3Candidate) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject()
    const request = tx.objectStore(STORE).openCursor()
    request.onerror = () => reject()
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) return
      const row = cursor.value
      countTask(result, row)
      if (offer && row?.adapter === 'h3' && (eligibleH3(row) || h3AuthorizationTarget(row))) {
        offer({
          id: row.id,
          ...(row.apiProfile.needsH3Auth ? { needsAuth: true as const } : row.apiProfile.sealedH3 ? { encrypted: true as const } : {}),
          createdAt: Number.isSafeInteger(row.createdAt) ? row.createdAt : 0,
        })
      }
      cursor.continue()
    }
  })
}

export async function auditVideoCredentials(offer?: (item: H3Candidate) => void): Promise<VideoAudit> {
  const result = { total: 0, withKey: 0, pendingWithKey: 0, unreadable: 0 }
  let db: IDBDatabase | undefined
  try {
    if (!(await indexedDB.databases()).some((entry) => entry.name === DB_NAME)) return result
    db = await openExisting()
    db.onversionchange = () => db?.close()
    if (db.objectStoreNames.contains(STORE)) await scan(db, result, offer)
  } catch {
    result.unreadable++
  } finally {
    db?.close()
  }
  return result
}
