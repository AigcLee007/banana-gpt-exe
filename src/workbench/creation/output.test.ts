import { expect, it, vi } from 'vitest'
import { snapshot } from './output'
it('checks actual output type and refuses empty images', async () => {
  const encode = (data: Blob | null) => ({ toBlob: (cb: BlobCallback) => cb(data) }) as HTMLCanvasElement
  const jpeg = new Blob(['image'],{type:'image/jpeg'})
  expect(await snapshot(encode(jpeg),'jpeg')).toBe(jpeg)
  await expect(snapshot(encode(jpeg),'png')).rejects.toThrow()
  await expect(snapshot(encode(null),'png')).rejects.toThrow()
})
import { record } from './record'
it('stops capture tracks if the encoder fails to start',async () => {
  const stop = vi.fn()
  vi.stubGlobal('MediaRecorder',class { static isTypeSupported(){return true} start(){throw Error()} })
  const canvas = {captureStream:()=>({getTracks:()=>[{stop}]})} as unknown as HTMLCanvasElement
  try {
    await expect(record(canvas,3,vi.fn(),new AbortController().signal)).rejects.toThrow('中断')
    expect(stop).toHaveBeenCalledOnce()
  } finally { vi.unstubAllGlobals() }
})
