import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { launchOffline } from './offline'

test('classic startup keeps a shared project image and removes only the unbound orphan', async ({}, info) => {
  test.setTimeout(90000)
  const profile = info.outputPath('retention-profile')
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const { openJournal } = createRequire(join(process.cwd(), 'package.json'))('./electron/workbench/journal.cjs')
  const journal = openJournal(join(profile, 'workbench', 'runtime.sqlite'))
  const { signal } = new AbortController()
  try {
    for (const projectId of ['first', 'second']) {
      const refs = journal.assets(() => 'fixture', () => ({ projectId, threadId: 'thread', signal }))
      refs.bind(() => ({ storage: 'images', storageId: 'kept', assetId: 'image:kept', mime: 'image/png', width: 1, height: 1, outputIndex: 0 }))
      if (projectId === 'first') refs.remove('image:kept')
    }
  } finally { journal.close() }
  const launch = () => launchOffline({ executablePath,
    args: ['--user-data-dir=' + profile, ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '0' },
  })
  const app = await launch()
  try {
    const page = await app.firstWindow()
    await page.waitForURL('app://local/index.html')
    await page.waitForFunction(async () => (await indexedDB.databases()).some(db => db.name === 'gpt-image-playground' && db.version === 9))
    expect(await page.evaluate(() => Boolean(window.desktopWorkbenchEnabled))).toBe(false)
    expect(await page.evaluate(() => window.desktopMayDeleteMedia!('images', 'kept'))).toBe(false)
    await page.evaluate(async () => {

      const dataUrl = document.createElement('canvas').toDataURL()
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('gpt-image-playground')
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction('images', 'readwrite')
          for (const id of ['kept', 'orphan']) tx.objectStore('images').put({ id, dataUrl, source: 'generated' })
          tx.oncomplete = () => resolve()
          tx.onabort = () => reject(tx.error)
        })
      } finally { db.close() }
    })
  } finally { await app.close() }
  const restarted = await launch()
  try {
    const page = await restarted.firstWindow()
    await page.waitForURL('app://local/index.html')
    await expect.poll(() => page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('gpt-image-playground')
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      try {
        return await new Promise<IDBValidKey[]>((resolve, reject) => {
          const keys = db.transaction('images').objectStore('images').getAllKeys()
          keys.onsuccess = () => resolve(keys.result)
          keys.onerror = () => reject(keys.error)
        })
      } finally { db.close() }
    }), { timeout: 15000 }).toEqual(['kept'])
  } finally { await restarted.close() }
})
