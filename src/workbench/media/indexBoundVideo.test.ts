// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { indexBoundVideo } from './indexBoundVideo'
import { dbTransaction } from '../../lib/db'
vi.mock('../../lib/db', () => ({ dbTransaction: vi.fn() }))
const tx = vi.mocked(dbTransaction)
const clip = { id: 'old', width: 32, height: 18, durationMs: 1200, digest: '2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881' }
const row = { id: 'old', blob: new Blob(['x'], { type: 'video/webm' }), mime: 'video/webm', size: 1 }
afterEach(() => { vi.resetAllMocks(); localStorage.clear() })
it.each(['missing', 'removed', 'owner', 'replaced'])('checks %s at index creation', async state => {
  const add = vi.fn()
  tx.mockResolvedValueOnce(undefined).mockResolvedValueOnce(row).mockImplementationOnce(async (_, __, run) => {
    const index = { result: state === 'removed' ? { removedAt: 0 } : undefined, onsuccess: () => {} }
    run([{ get: () => ({ result: state === 'replaced' ? { ...row, uploadedAt: 1 } : row }) }, { get: () => index, add }] as unknown as IDBObjectStore[])
    if (state === 'owner') localStorage.setItem('aap:studio-local-owner:media:old', '1')
    index.onsuccess()
  })
  await indexBoundVideo(clip)
  expect(tx).toHaveBeenCalledTimes(3)
  if (state === 'missing') expect(add).toHaveBeenCalledWith(expect.objectContaining({ storageId: 'old', duration: 1.2 }))
  else expect(add).not.toHaveBeenCalled()
})
