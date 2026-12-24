import { test } from 'node:test'
import assert from 'node:assert/strict'
import responses from '../../electron/workbench/providers/responses.cjs'
import messages from '../../electron/workbench/providers/messages.cjs'
import gemini from '../../electron/workbench/providers/gemini.cjs'

// Protocol fixtures only. No transport, credentials or qualification reports.
function frames(protocol, name, args, text) {
  const usage = { input_tokens: 4, output_tokens: 2 }
  const id = `call-${name}`
  if (protocol === 'responses') {
    const item = name ? { type: 'function_call', name, call_id: id, arguments: JSON.stringify(args) }
      : { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] }
    return [{ type: 'response.completed', response: { status: 'completed', output: [item], usage } }]
  }
  if (protocol === 'gemini') {
    const part = name ? { functionCall: { id, name, args }, thoughtSignature: `sig-${name}` } : { text }
    return [{ candidates: [{ finishReason: 'STOP', content: { parts: [part] } }],
      usageMetadata: { promptTokenCount: 4, totalTokenCount: 6 } }]
  }
  return [
    { type: 'message_start', message: { role: 'assistant', content: [], usage } },
    { type: 'content_block_start', index: 0, content_block: name
      ? { type: 'tool_use', name, id, input: {} } : { type: 'text', text } },
    ...(name ? [...JSON.stringify(args)].map(partial_json => ({ type: 'content_block_delta',
      index: 0, delta: { type: 'input_json_delta', partial_json } })) : []),
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', usage, delta: { stop_reason: name ? 'tool_use' : 'end_turn' } },
    { type: 'message_stop' },
  ]
}

function readResult(protocol, body, name) {
  const id = `call-${name}`
  if (protocol === 'responses') {
    const last = body.input.at(-1)
    assert.equal(last.type, 'function_call_output')
    assert.equal(last.call_id, id)
    return JSON.parse(last.output)
  }
  if (protocol === 'messages') {
    const last = body.messages.at(-1).content[0]
    assert.equal(last.type, 'tool_result')
    assert.equal(last.tool_use_id, id)
    return JSON.parse(last.content)
  }
  assert.equal(body.contents.at(-2).parts[0].thoughtSignature, `sig-${name}`)
  const last = body.contents.at(-1).parts[0].functionResponse
  assert.equal(last.id, id)
  assert.equal(last.name, name)
  return last.response
}

for (const [protocol, provider] of Object.entries({ responses, messages, gemini })) {
  test(`${protocol} offline lookup → quote → answer with only the required tool per turn`, () => {
    const history = []
    let code
    for (const name of ['lookup', 'quote', null]) {
      const tools = name ? [{ name, description: name, parameters: { type: 'object' } }] : []
      const adapter = provider('fixture', [{ role: 'user', content: 'tea' }], { history, tools })
      const { body } = adapter
      const definitions = protocol === 'gemini' ? body.tools[0].functionDeclarations : body.tools
      assert.deepEqual(definitions.map(t => t.name), name ? [name] : [])
      if (name === 'quote') code = readResult(protocol, body, 'lookup').code
      const args = name === 'lookup' ? { id: 'tea' } : { code }
      const text = name ? '' : `${code} ${readResult(protocol, body, 'quote').credits}`
      const { result } = frames(protocol, name, args, text).map(frame => adapter.event(frame, 'offline-marker')).at(-1)
      assert.deepEqual([result.inputTokens, result.outputTokens], [4, 2])
      if (!name) {
        assert.deepEqual(result.calls, [])
        assert.equal(result.text, 'T7 7')
        break
      }
      const lookup = name === 'lookup'
      assert.deepEqual(result.calls.map(c => [c.name, c.args]), [[name, lookup ? { id: 'tea' } : { code: 'T7' }]])
      const output = lookup ? { code: 'T7' } : { credits: 7 }
      history.push(...result.continuation(new Map([[result.calls[0].id, output]])))
    }
  })
}
