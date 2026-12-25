import { expect, it } from 'vitest'
import { camera } from './motion'
it('supports reversible zoom, eased pan and fade without exposing borders', () => {
  expect(camera('推进',1)).toEqual(camera('拉远',0))
  expect(camera('向右平移',-1).x).toBe(0)
  expect(camera('向右平移',1.1).x).toBe(1)
  expect(camera('淡入',.5).opacity).toBe(1)
})
import { vi } from 'vitest'
import { play } from './motion'
it('resumes at scrub position, ends once and cancels pending frames', () => {
  const callbacks: FrameRequestCallback[] = []
  const cancel = vi.fn(), draw = vi.fn(), done = vi.fn()
  vi.stubGlobal('requestAnimationFrame',(cb:FrameRequestCallback) => callbacks.push(cb))
  vi.stubGlobal('cancelAnimationFrame',cancel)
  try {
    play(2,.5,draw,done)
    expect(draw).toHaveBeenCalledWith(.5)
    callbacks[0](performance.now()+2000)
    expect(draw).toHaveBeenLastCalledWith(1)
    expect(done).toHaveBeenCalledOnce()
    play(2,1,draw,done)()
    expect(draw).toHaveBeenLastCalledWith(0)
    expect(cancel).toHaveBeenCalledWith(2)
  } finally { vi.unstubAllGlobals() }
})
