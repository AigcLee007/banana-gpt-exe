import { expect, it, vi } from 'vitest'
import { snapshot } from './output'
it('checks actual output type and refuses empty images', async () => {
  const encode = (data: Blob | null) => ({ toBlob: (cb: BlobCallback) => cb(data) }) as HTMLCanvasElement
  const jpeg = new Blob(['image'],{type:'image/jpeg'})
  expect(await snapshot(encode(jpeg),'jpeg')).toBe(jpeg)
  await expect(snapshot(encode(jpeg),'png')).rejects.toThrow()
  await expect(snapshot(encode(null),'png')).rejects.toThrow()
})
