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
function metered(start: object, usage: object) {
  const p = messages('route', [], { tools, history: [] })
  p.event({ type: 'message_start', message: { role: 'assistant', content: [], usage: start } })
  p.event({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '完成' } })
  p.event({ type: 'content_block_stop', index: 0 })
  p.event({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage })
  return p.event({ type: 'message_stop' }).result
}
it('counts cache writes and reads once, merging final cumulative Messages measurements', () => {
  const start = { input_tokens: 6, cache_creation_input_tokens: 10, cache_read_input_tokens: 1024,
    cache_creation: { ephemeral_5m_input_tokens: 10 }, output_tokens: 1 }
  expect(metered(start, { output_tokens: 9 })).toMatchObject({ inputTokens: 1040, outputTokens: 9 })
  expect(metered(start, { ...start, input_tokens: 8, output_tokens: 7 })).toMatchObject({ inputTokens: 1042, outputTokens: 7 })
  expect(metered({ input_tokens: 0 }, { cache_read_input_tokens: 3, output_tokens: 2 }).inputTokens).toBe(3)
})
it.each([-1, 0.1, '12', Number.MAX_SAFE_INTEGER])('marks malformed cache usage %s as unverified', count => {
  expect(metered({ input_tokens: 6, cache_read_input_tokens: count }, { output_tokens: 5 }).inputTokens).toBeUndefined()
})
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
function thinking() {
  const p = messages('route', [], { tools, history: [] })
  p.event({ type: 'message_start', message: { role: 'assistant', content: [] } })
  expect(p.event({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } })).toEqual({})
  return p
}
it('keeps signed and redacted blocks private and in tool continuation order', () => {
  const p = thinking()
  for (const delta of [{ type: 'thinking_delta', thinking: 'private' }, { type: 'signature_delta', signature: 'sig' }]) {
    expect(p.event({ type: 'content_block_delta', index: 0, delta })).toEqual({})
  }
  p.event({ type: 'content_block_stop', index: 0 })
  const hidden = { type: 'redacted_thinking', data: 'opaque' }
  expect(p.event({ type: 'content_block_start', index: 1, content_block: hidden })).toEqual({})
  p.event(stop)
  const call = { type: 'tool_use', id: 'a', name: 'lookup', input: {} }
  p.event({ type: 'content_block_start', index: 2, content_block: call })
  p.event({ type: 'content_block_stop', index: 2 })
  p.event({ type: 'message_delta', delta: { stop_reason: 'tool_use' } })
  const { result } = p.event({ type: 'message_stop' })
  expect(JSON.stringify(result)).not.toMatch(/private|opaque|sig/)
  expect(result.continuation(new Map())[0].content).toEqual([{ type: 'thinking', thinking: 'private', signature: 'sig' }, hidden, call])
})
it('rejects unsigned, oversized or out-of-order thinking and hidden-only answers', () => {
  const p = thinking()
  const send = (delta: unknown) => p.event({ type: 'content_block_delta', index: 0, delta })
  expect(() => p.event({ type: 'content_block_stop', index: 0 })).toThrow()
  expect(() => send({ type: 'thinking_delta', thinking: 'x'.repeat(262145) })).toThrow()
  expect(() => send({ type: 'signature_delta', signature: ' ' })).toThrow()
  send({ type: 'signature_delta', signature: 'sig' })
  expect(() => send({ type: 'thinking_delta', thinking: 'late' })).toThrow()
  p.event({ type: 'content_block_stop', index: 0 })
  expect(() => p.event({ type: 'message_delta', delta: { stop_reason: 'end_turn' } })).toThrow()
})
