import { createRequire } from 'node:module'
import { expect, it } from 'vitest'

const { canUndo } = createRequire(import.meta.url)('../../../electron/workbench/checkpoints.cjs')

it('只撤销当前仍匹配的自有改动', () => {
  const point = { runId: 'r1', afterVersion: 'v2' }
  expect(canUndo(point, 'r1', 'v2')).toBe(true)
  expect(canUndo(point, 'r1', 'human-change')).toBe(false)
  expect(canUndo(point, 'r2', 'v2')).toBe(false)
  expect(canUndo({ runId: 'r1' }, 'r1', undefined)).toBe(false)
})
