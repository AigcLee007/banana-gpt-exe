import { createRequire } from 'node:module'
import { expect, it } from 'vitest'
const messages = createRequire(import.meta.url)('../../../electron/workbench/providers/messages.cjs')
const tools = [{ name: 'lookup', description: 'lookup', parameters: { type: 'object' } }]
const open = () => {
  const p = messages('route', [], { tools, history: [] })
  p.event({ type: 'message_start', message: { role: 'assistant', content: [], usage: { input_tokens: 6 } } })
  p.event({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '查找' } })
  p.event({ type: 'content_block_stop', index: 0 })
  p.event({ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'a', name: 'lookup', input: {} } })
  return p
}
const delta = (partial_json: string) => ({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json } })
const stop = { type: 'content_block_stop', index: 1 }
it('keeps Messages block order and releases parsed calls only on message_stop', () => {
  const p = open()
  expect(p.body.tools[0].input_schema).toEqual(tools[0].parameters)
  expect(p.event(delta('{"q":"'))).toEqual({})
  p.event(delta('茶"}'))
  expect(p.event(stop)).toEqual({})
  expect(p.event({ type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 3 } })).toEqual({})
  const { result } = p.event({ type: 'message_stop' })
  expect(result).toMatchObject({ text: '查找', calls: [{ id: 'a', name: 'lookup', args: { q: '茶' } }], inputTokens: 6, outputTokens: 3 })
  const history = result.continuation(new Map([['a', { ok: true }]]))
  expect(history[0].content.map((b: {type:string}) => b.type)).toEqual(['text', 'tool_use'])
  expect(messages('route', [], { tools, history }).body.messages[1].content)
    .toEqual([{ type: 'tool_result', tool_use_id: 'a', content: '{"ok":true}' }])
})
it.each(['{', 'null', '[]'])('rejects invalid Messages arguments %s', partial => {
  const p = open()
  p.event(delta(partial))
  expect(() => p.event(stop)).toThrow()
})
