const DB_NAME = 'gpt-image-playground'
const STORE = 'videoTasks'

type VideoAudit = { total: number, withKey: number, pendingWithKey: number, unreadable: number }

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

function scan(db: IDBDatabase, result: VideoAudit): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject()
    const request = tx.objectStore(STORE).openCursor()
    request.onerror = () => reject()
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) return
      countTask(result, cursor.value)
      cursor.continue()
    }
  })
}

export async function auditVideoCredentials(): Promise<VideoAudit> {
  const result = { total: 0, withKey: 0, pendingWithKey: 0, unreadable: 0 }
  let db: IDBDatabase | undefined
  try {
    if (!(await indexedDB.databases()).some(entry => entry.name === DB_NAME)) return result
    db = await openExisting()
    db.onversionchange = () => db?.close()
    if (db.objectStoreNames.contains(STORE)) await scan(db, result)
  } catch {
    result.unreadable++
  } finally {
    db?.close()
  }
  return result
}
