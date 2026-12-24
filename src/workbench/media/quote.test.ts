import { expect, it } from 'vitest'
import { reserve } from './quote'

it('compares whole thousandths against the remaining budget, rounding fractions up', () => {
  expect(reserve(10000, 2500, 7.5)).toBe('allow')
  expect(reserve(10000, 2501, 7.5)).toBe('over')
  expect(reserve(10000, 2500, 7.50001)).toBe('over')
  expect(reserve(1001, 0, 1.001)).toBe('allow')
  expect(reserve(2007, 0, 2.007)).toBe('allow')
  expect(reserve(0, 0, 1e-8)).toBe('over')
})

it('does not approve unknown prices or malformed balances', () => {
  for (const value of [undefined, 0, -1, NaN, Infinity]) expect(reserve(10000, 0, value)).toBe('unknown')
  for (const value of [-1, 0.1, Infinity, 2 ** 53]) {
    expect(reserve(value, 0, 1)).toBe('unknown')
    expect(reserve(10000, value, 1)).toBe('unknown')
  }
})
