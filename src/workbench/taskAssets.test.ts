import { expect, it } from 'vitest'
import { filterAssets, taskAssets } from './taskAssets'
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

it('combines language, literal content and turn labels without changing source ids', () => {
  const entries = taskAssets(Array.from({ length: 120 }, (_, i) =>
    turn(`\`\`\`CSS\n.Card[${i + 1}] 春茶\n\`\`\`\n\`\`\`tsx\n<Card />\n\`\`\``)))
  expect(filterAssets(entries, 'css', '  .card[12]  ').map(item => item.id)).toEqual(['12-1'])
  expect(filterAssets(entries, '', '第 12 轮').map(item => item.id)).toEqual(['12-1', '12-2'])
  expect(filterAssets(entries, 'tsx', '春茶')).toEqual([])
  expect(filterAssets(entries, 'css', '春茶')).toHaveLength(120)
  expect(filterAssets(entries, '', '  ')).toHaveLength(240)
})
