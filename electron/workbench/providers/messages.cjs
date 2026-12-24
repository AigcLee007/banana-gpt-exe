// A single request owns its block index and completion state.
module.exports = function messages(model, input) {
  let phase = 'start', index = 0
  return {
    path: '/v1/messages', headers: { 'anthropic-version': '2023-06-01' },
    body: { model, messages: input, max_tokens: 4096, stream: true },
    event(frame) {
      if (frame.error) throw Error()
      switch (frame.type) {
        case 'ping': return {}
        case 'message_start':
          if (phase !== 'start' || frame.message?.role !== 'assistant' ||
              !Array.isArray(frame.message.content) || frame.message.content.length) throw Error()
          phase = 'between'
          return {}
        case 'content_block_start':
          if (phase !== 'between' || frame.index !== index || frame.content_block?.type !== 'text' ||
              typeof frame.content_block.text !== 'string') throw Error()
          phase = 'text'
          return { delta: frame.content_block.text }
        case 'content_block_delta':
          if (phase !== 'text' || frame.index !== index || frame.delta?.type !== 'text_delta' ||
              typeof frame.delta.text !== 'string') throw Error()
          return { delta: frame.delta.text }
        case 'content_block_stop':
          if (phase !== 'text' || frame.index !== index) throw Error()
          index++
          phase = 'between'
          return {}
        case 'message_delta':
          if (phase !== 'between' || !index || frame.delta?.stop_reason !== 'end_turn') throw Error()
          phase = 'finished'
          return {}
        case 'message_stop':
          if (phase !== 'finished') throw Error()
          return { done: true }
        default: throw Error()
      }
    },
  }
}
