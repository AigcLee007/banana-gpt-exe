import { expect, it, vi } from 'vitest'
import { background, sizes, initial } from './scene'
it('keeps all presets even and matches export proportions', () => {
  for (const [ratio, [w,h]] of Object.entries(sizes)) {
    const [a,b] = ratio.split(':').map(Number)
    expect([w*b, w%2, h%2]).toEqual([h*a,0,0])
  }
})
it('fills the entire frame with the custom solid color', () => {
  const ctx = { canvas: { width: 20, height: 12 }, fillRect: vi.fn(), fillStyle: '' }
  background(ctx as unknown as CanvasRenderingContext2D, {...initial, solid:'#ffcc00'})
  expect(ctx.fillStyle).toBe('#ffcc00')
  expect(ctx.fillRect).toHaveBeenCalledWith(0,0,20,12)
})
import { titleLines } from './scene'
it('wraps Chinese titles without splitting surrogate pairs or dropping manual breaks', () => {
  expect(titleLines('你好🌊\n\n山', s => [...s].length <= 2)).toEqual(['你好','🌊','','山'])
})
import { decodePhoto } from './photo'
it('rejects disguised SVG, oversize and empty inputs before decoding', async () => {
  await expect(decodePhoto(new File(['<svg/>'],'a.png',{type:'image/png'}))).rejects.toThrow('不符')
  for (const size of [0,21*1024**2]) await expect(decodePhoto({size,type:'image/png'} as File)).rejects.toThrow('20 MB')
})
import { cover } from './scene'
it('keeps the image covering the frame across both crop axes', () => {
  expect(cover(200,100,{width:100,height:100},1,50,100)).toEqual([0,-100,200,200])
  expect(cover(100,100,{width:200,height:100},2,50,50)).toEqual([-150,-50,400,200])
})
