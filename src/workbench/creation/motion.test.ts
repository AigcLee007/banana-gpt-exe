import { expect, it } from 'vitest'
import { camera } from './motion'
it('supports reversible zoom, eased pan and fade without exposing borders', () => {
  expect(camera('推进',1)).toEqual(camera('拉远',0))
  expect(camera('向右平移',-1).x).toBe(0)
  expect(camera('向右平移',1.1).x).toBe(1)
  expect(camera('淡入',.5).opacity).toBe(1)
})
