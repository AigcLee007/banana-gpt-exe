import { expect, it } from 'vitest'
import { taskAssets } from './taskAssets'
import type { TextTurn } from './runtime/contracts'

const turn = (answer: string, status: TextTurn['status'] = 'done'): TextTurn =>
  ({ answer, status, prompt: '草稿', error: '' })

it('indexes only completed snippets newest turn first without losing their source positions', () => {
  const code = '```ts\nsame\n```'
  const turns = [turn(code), turn(code, 'error'), turn(`${code}\n${code}`), turn(code, 'running')]
  expect(taskAssets(turns).map(item => item.id)).toEqual(['3-1', '3-2', '1-1'])
  expect(taskAssets([])).toEqual([])
  expect(taskAssets([turn('正文')])).toEqual([])
})
