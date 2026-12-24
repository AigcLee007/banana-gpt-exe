import { expect, it } from 'vitest'
import { lineDiff } from './lineDiff'

it('preserves both line numbers, whitespace and duplicate lines across edits', () => {
  const rows = lineDiff('A\r\n B\r\nA\r\nC', 'A\nB\nA\nC\n')!
  expect(rows.map(row => [row.before, row.after, row.text])).toEqual([
    [1, 1, 'A'], [2, undefined, ' B'], [undefined, 2, 'B'], [3, 3, 'A'], [4, 4, 'C'], [undefined, 5, ''],
  ])
  expect(lineDiff('', 'hi')).toEqual([{ after: 1, text: 'hi' }])
  expect(lineDiff('hi', '')).toEqual([{ before: 1, text: 'hi' }])
})

it('bounds line and character costs before constructing the comparison', () => {
  expect(lineDiff('x\n'.repeat(400), 'x')).toBeNull()
  expect(lineDiff('x', 'a'.repeat(65537))).toBeNull()
  expect(lineDiff('x', 'x')).toEqual([{ before: 1, after: 1, text: 'x' }])
})
