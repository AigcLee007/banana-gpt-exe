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
