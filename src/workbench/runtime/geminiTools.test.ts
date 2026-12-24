import { createRequire } from 'node:module'
import { expect, it } from 'vitest'
const gemini = createRequire(import.meta.url)('../../../electron/workbench/providers/gemini.cjs')
const tools = [{ name: 'lookup', description: 'lookup', parameters: { type: 'object' } }]
const open = (history: unknown[] = []) => gemini('route', [], { tools, history })
const frame = (parts: object[], finishReason?: string) => ({
  candidates: [{ content: { role: 'model', parts }, finishReason }],
  usageMetadata: { promptTokenCount: 8, totalTokenCount: 12 },
})
const call = { functionCall: { id: 'a', name: 'lookup', args: { q: 'tea' } }, thoughtSignature: 'opaque' }
it('keeps native parts private and matches out-of-order results including an id-less call', () => {
  const p = open()
  const first = [{ text: 'private', thought: true }, { text: '查找' }, call]
  expect(p.event(frame(first))).toEqual({ delta: '查找' })
  const last = { functionCall: { name: 'lookup', args: {} } }
  const { result } = p.event(frame([last], 'STOP'))
  expect(result).toMatchObject({ text: '查找', inputTokens: 8, outputTokens: 4 })
  const history = result.continuation(new Map([[result.calls[1].id, { n: 2 }], ['a', { n: 1 }]]))
  expect(open(history).body.contents).toEqual([{ role: 'model', parts: [...first, last] },
    { role: 'user', parts: [{ functionResponse: { id: 'a', name: 'lookup', response: { n: 1 } } },
      { functionResponse: { name: 'lookup', response: { n: 2 } } }] }])
  expect(() => p.event(frame([call], 'STOP'))).toThrow()
})
it.each([[call, call], [{ ...call, text: 'mixed' }], [{ functionCall: { name: 'other', args: {} } }],
  [{ functionCall: { name: 'lookup', args: [] } }]])('rejects invalid Gemini calls', (...parts) => {
  expect(() => open().event(frame(parts, 'STOP'))).toThrow()
})
