import { afterEach, expect, it, vi } from 'vitest'
import { auditVideoCredentials, eligibleH3 } from './videoAudit'

const empty = { total: 0, withKey: 0, pendingWithKey: 0, unreadable: 0 }
const name = 'gpt-image-playground'

afterEach(() => vi.unstubAllGlobals())

it('does not open or create a missing database', async () => {
  const open = vi.fn()
  vi.stubGlobal('indexedDB', { databases: async () => [{ name: 'other' }], open })
  expect(await auditVideoCredentials()).toEqual(empty)
  expect(open).not.toHaveBeenCalled()
})

it('reports inaccessible storage without exposing the error', async () => {
  vi.stubGlobal('indexedDB', { databases: async () => { throw new Error('private') } })
  expect(await auditVideoCredentials()).toEqual({ ...empty, unreadable: 1 })
})

it('aborts creation if the database disappears between listing and opening', async () => {
  const abort = vi.fn()
  const request = { transaction: { abort } } as unknown as IDBOpenDBRequest
  vi.stubGlobal('indexedDB', { databases: async () => [{ name }], open() {
    queueMicrotask(() => {
      request.onupgradeneeded?.call(request, {} as IDBVersionChangeEvent)
      request.onerror?.call(request, new Event('error'))
    })
    return request
  } })
  expect(await auditVideoCredentials()).toEqual({ ...empty, unreadable: 1 })
  expect(abort).toHaveBeenCalledOnce()
})

function installHistory(rows: unknown[], hasStore = true) {
  const cursorRequest = {} as IDBRequest<IDBCursorWithValue | null>
  let index = 0
  function next() {
    queueMicrotask(() => {
      const result = index < rows.length ? { value: rows[index++], continue: next } : null
      Object.assign(cursorRequest, { result })
      cursorRequest.onsuccess?.call(cursorRequest, new Event('success'))
      if (!result) tx.oncomplete?.call(tx, new Event('complete'))
    })
  }
  const tx = { objectStore: () => ({ openCursor() { next(); return cursorRequest } }) } as unknown as IDBTransaction
  const transaction = vi.fn(() => tx)
  const close = vi.fn()
  const db = { objectStoreNames: { contains: (store: string) => hasStore && store === 'videoTasks' }, transaction, close }
  const open = vi.fn(() => {
    const request = { result: db } as unknown as IDBOpenDBRequest
    queueMicrotask(() => request.onsuccess?.call(request, new Event('success')))
    return request
  })
  vi.stubGlobal('indexedDB', { databases: async () => [{ name }], open })
  return { open, transaction, close }
}

it('closes older databases without adding a video store', async () => {
  const db = installHistory([], false)
  expect(await auditVideoCredentials()).toEqual(empty)
  expect(db.transaction).not.toHaveBeenCalled()
  expect(db.close).toHaveBeenCalledOnce()
})

it('counts only nonblank snapshot keys and separates active work using a readonly cursor', async () => {
  const apiProfile = { apiKey: 'private' }
  const db = installHistory([
    ...['queued', 'running', 'done', 'error', 'canceled'].map(status => ({ status, apiProfile })),
    { status: 'done', processing: true, apiProfile },
    { status: 'queued', apiProfile: { apiKey: '  ' } },
    { status: 'running' },
    { status: 'done', apiProfile: { apiKey: 123 } },
    null,
  ])
  expect(await auditVideoCredentials()).toEqual({ total: 10, withKey: 6, pendingWithKey: 3, unreadable: 2 })
  expect(db.open).toHaveBeenCalledWith(name)
  expect(db.transaction).toHaveBeenCalledWith('videoTasks', 'readonly')
  expect(db.close).toHaveBeenCalledOnce()
})

it('only offers pending first-party H3 records and keeps keys out of the list', async () => {
  const apiProfile = {
    apiKey: 'private',
    baseUrl: 'https://vip.aittco.com/v1',
    profileId: 'p',
  }
  const task = {
    apiProfile,
    apiProfileId: 'p',
    adapter: 'h3',
    id: 'local',
    remoteTaskId: 'remote',
    status: 'queued',
    createdAt: 123,
  }
  installHistory([
    task,
    { ...task, adapter: 'sd' },
    { ...task, status: 'done' },
    { ...task, apiProfileId: 'other' },
    { ...task, remoteTaskId: '../test' },
    { ...task, apiProfile: { ...apiProfile, baseUrl: 'https://example.com' } },
    {
      ...task,
      apiProfile: { ...apiProfile, profileId: 'portal-managed' },
      apiProfileId: 'portal-managed',
    },
  ])
  const list: unknown[] = []
  await auditVideoCredentials((item) => list.push(item))
  expect(list).toEqual([{ id: 'local', createdAt: 123 }])
})

it('keeps encrypted H3 candidates queryable without counting them as plaintext', async () => {
  const apiProfile = {profileId:'p',apiKey:'',sealedH3:'v1:AAAA',baseUrl:'https://vip.aittco.com'}
  const task = {id:'a',remoteTaskId:'b',adapter:'h3',status:'running',createdAt:1,apiProfile}
  const list:unknown[]=[]
  installHistory([task])
  expect(await auditVideoCredentials(row=>list.push(row))).toEqual({...empty,total:1})
  expect(list).toEqual([{id:'a',createdAt:1,encrypted:true}])
  expect(eligibleH3(task)).toEqual({localId:'a',remoteId:'b',profileId:'p',sealedH3:'v1:AAAA'})
  expect(eligibleH3({...task,apiProfile:{...apiProfile,apiKey:'other'}})).toBeUndefined()
})
