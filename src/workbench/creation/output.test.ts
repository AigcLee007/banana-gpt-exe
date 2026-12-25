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
import { withDuration } from './duration'
it('writes finite WebM duration only in the supported streaming header',async () => {
  const raw = new Blob([new Uint8Array([0x18,0x53,0x80,0x67,1,255,255,255,255,255,255,255,0x15,0x49,0xa9,0x66,135,0x2a,0xd7,0xb1,0x83,0x0f,0x42,0x40,0x16,0x54,0xae,0x6b])])
  const fixed = await withDuration(raw,3)
  expect(new DataView(await fixed.arrayBuffer()).getFloat64(27)).toBe(3000)
  expect(await withDuration(fixed,3)).toBe(fixed)
  expect(await withDuration(junk,3)).toBe(junk)
})
const junk = new Blob(['other'])
it('ignores a late data event from a cancelled capture', async () => {
  const stop = vi.fn()
  const cancel = vi.fn()
  const controller = new AbortController()
  vi.stubGlobal('requestAnimationFrame', () => 7)
  vi.stubGlobal('cancelAnimationFrame', cancel)
  vi.stubGlobal('MediaRecorder', class {
    state = 'recording'
    static isTypeSupported() { return true }
    start() {}
    ondataavailable?: (event: {data: Blob}) => void
    onstop?: () => void
    stop() {
      this.ondataavailable?.({data:new Blob(['partial'])})
      this.onstop?.()
    }
  })
  try {
    const canvas = {captureStream:()=>({getTracks:()=>[{stop}]})} as unknown as HTMLCanvasElement
    const result = record(canvas,3,vi.fn(),controller.signal)
    controller.abort()
    await expect(result).rejects.toThrow('中断')
    expect(stop).toHaveBeenCalledOnce()
    expect(cancel).toHaveBeenCalledWith(7)
  } finally { vi.unstubAllGlobals() }
})
