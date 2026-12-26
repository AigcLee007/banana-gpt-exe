// The final counters are cumulative. Cache creation details subdivide the
// creation total and must not be added a second time.
function measuredInput(start, end) {
  const usage = { ...start, ...end }
  const parts = [usage.input_tokens, usage.cache_creation_input_tokens ?? 0, usage.cache_read_input_tokens ?? 0]
  if (!parts.every(n => Number.isSafeInteger(n) && n >= 0)) return
  const total = parts.reduce((a, b) => a + b)
  if (Number.isSafeInteger(total)) return total
}

// A single request owns its block index and completion state.
module.exports = function messages(model, input, session) {
  let phase = 'start', index = 0
  const blocks = [], calls = []
  let hiddenSize = 0, visible = false
  function hidden(value, required = false) {
    if (typeof value !== 'string' || (required && !value.trim()) || hiddenSize + value.length > 262144) throw Error()
    hiddenSize += value.length
    return value
  }
  let partial = '', startUsage, inputTokens, outputTokens
  const body = { model, messages: input, max_tokens: 4096, stream: true }
  if (session) {
    if (session.instructions) body.system = session.instructions
    body.messages = [...input, ...session.history]
    if (!session.answerOnly) body.tools = session.tools.map(({ name, description, parameters }) => ({ name, description, input_schema: parameters }))
  }
  return {
    path: '/v1/messages', headers: { 'anthropic-version': '2023-06-01' },
    body,
    event(frame) {
      if (frame.error) throw Error()
      switch (frame.type) {
        case 'ping': return {}
        case 'message_start':
          if (phase !== 'start' || frame.message?.role !== 'assistant' ||
              !Array.isArray(frame.message.content) || frame.message.content.length) throw Error()
          phase = 'between'
          startUsage = frame.message.usage
          return {}
        case 'content_block_start':
          if (phase !== 'between' || frame.index !== index) throw Error()
          if (frame.content_block?.type === 'thinking') {
            const { thinking, signature = '' } = frame.content_block
            blocks.push({ type: 'thinking', thinking: hidden(thinking), signature: hidden(signature, signature !== '') })
            phase = 'thinking'
            return {}
          }
          if (frame.content_block?.type === 'redacted_thinking') {
            blocks.push({ type: 'redacted_thinking', data: hidden(frame.content_block.data, true) })
            phase = 'redacted'
            return {}
          }
          if (session && frame.content_block?.type === 'tool_use') {
            const { id, name, input } = frame.content_block
            if (phase !== 'between' || frame.index !== index || !input || typeof input !== 'object' ||
                Array.isArray(input) || Object.keys(input).length || typeof id !== 'string' || !id.trim() ||
                !session.tools.some(tool => tool.name === name) || calls.some(call => call.id === id)) throw Error()
            blocks.push({ type: 'tool_use', id, name, input })
            phase = 'tool'
            partial = ''
            return {}
          }
          if (phase !== 'between' || frame.index !== index || frame.content_block?.type !== 'text' ||
              typeof frame.content_block.text !== 'string') throw Error()
          phase = 'text'
          visible ||= !!frame.content_block.text.trim()
          blocks.push({ type: 'text', text: frame.content_block.text })
          return { delta: frame.content_block.text }
        case 'content_block_delta':
          if (phase === 'thinking') {
            if (frame.index !== index) throw Error()
            const block = blocks[index]
            if (frame.delta?.type === 'signature_delta') block.signature += hidden(frame.delta.signature, true)
            else if (!block.signature && frame.delta?.type === 'thinking_delta') block.thinking += hidden(frame.delta.thinking)
            else throw Error()
            return {}
          }
          if (phase === 'tool') {
            if (frame.index !== index || frame.delta?.type !== 'input_json_delta' ||
                typeof frame.delta.partial_json !== 'string') throw Error()
            partial += frame.delta.partial_json
            if (partial.length > 65536) throw Error()
            return {}
          }
          if (phase !== 'text' || frame.index !== index || frame.delta?.type !== 'text_delta' ||
              typeof frame.delta.text !== 'string') throw Error()
          if (session) blocks[index].text += frame.delta.text
          visible ||= !!frame.delta.text.trim()
          return { delta: frame.delta.text }
        case 'content_block_stop':
          if (frame.index !== index || !['text', 'tool', 'thinking', 'redacted'].includes(phase)) throw Error()
          if (phase === 'thinking' && !blocks[index].signature) throw Error()
          if (phase === 'tool') {
            const block = blocks[index]
            if (partial) block.input = JSON.parse(partial)
            if (!block.input || typeof block.input !== 'object' || Array.isArray(block.input)) throw Error()
            calls.push({ id: block.id, name: block.name, args: block.input })
          }
          index++
          phase = 'between'
          return {}
        case 'message_delta':
          if (session && phase === 'between' && ['max_tokens', 'model_context_window_exceeded', 'pause_turn'].includes(frame.delta?.stop_reason))
            throw Error('AGENT_INCOMPLETE')
          if (phase !== 'between' || (!visible && !calls.length) || frame.delta?.stop_reason !== (calls.length ? 'tool_use' : 'end_turn')) throw Error()
          inputTokens = measuredInput(startUsage, frame.usage)
          outputTokens = frame.usage?.output_tokens
          phase = 'finished'
          return {}
        case 'message_stop':
          if (phase !== 'finished') throw Error()
          phase = 'done'
          if (session) return { result: {
            text: blocks.filter(block => block.type === 'text').map(block => block.text).join('').trim(),
            calls, inputTokens, outputTokens,
            continuation: results => [
              { role: 'assistant', content: blocks },
              { role: 'user', content: calls.map(({ id }) => ({
                type: 'tool_result', tool_use_id: id, content: JSON.stringify(results.get(id)),
              })) },
            ],
          } }
          return { done: true }
        default: throw Error()
      }
    },
  }
}
