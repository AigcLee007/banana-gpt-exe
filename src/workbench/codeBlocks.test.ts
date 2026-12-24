import { expect, it } from 'vitest'
import { codeBlocks, comparisonOptions } from './codeBlocks'

it('bounds the number of controls and keeps the remainder available as prose', () => {
  const reply = '```js\nx\n```\n'.repeat(65)
  const blocks = codeBlocks(reply)
  expect(blocks).toHaveLength(64)
  expect(reply.slice(blocks.at(-1)!.end).trim()).toEqual('```js\nx\n```')
  expect(codeBlocks('```js\n'.repeat(10000))).toEqual([])
})

it('reads adjacent closed fences, preserving indentation, prose and unfinished text', () => {
  const reply = '说明\r\n```C++\r\n  foo\r\n```\r\n```css\n.a{}\n```\n尾注\n```js\n未完成'
  const blocks = codeBlocks(reply)
  expect(blocks.map(b => [b.language, b.content])).toEqual([['C++', '  foo'], ['css', '.a{}']])
  expect(reply.slice(0, blocks[0].start).trim()).toBe('说明')
  expect(reply.slice(blocks[1].end).trim()).toBe('尾注\n```js\n未完成')
  expect(codeBlocks('```js\n```\n```ts\nx\n```').map(b => b.content)).toEqual(['', 'x'])
})

it('pairs languages case-insensitively by occurrence even after reordering', () => {
  const older = codeBlocks('```ts\n1\n```\n```CSS\n2\n```\n```ts\n3\n```')
  const newer = codeBlocks('```css\n4\n```\n```TS\n5\n```\n```ts\n6\n```\n```js\n7\n```')
  expect(comparisonOptions(older, newer)).toEqual([
    { current: 0, matches: [1], preferred: 1 },
    { current: 1, matches: [0, 2], preferred: 0 },
    { current: 2, matches: [0, 2], preferred: 2 },
  ])
})
