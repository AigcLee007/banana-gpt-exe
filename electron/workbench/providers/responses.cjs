function textOnly(data, key) {
  if (data?.error || (data?.status !== undefined && data.status !== 'completed') ||
      !Array.isArray(data?.output)) throw Error('BAD_AGENT_RESPONSE')
  const parts = []
  for (const item of data.output) {
    if (item?.type === 'reasoning') continue
    if (item?.type !== 'message' || item.role !== 'assistant' || !Array.isArray(item.content))
      throw Error('BAD_AGENT_RESPONSE')
    for (const part of item.content) {
      if (part?.type !== 'output_text' || typeof part.text !== 'string') throw Error('BAD_AGENT_RESPONSE')
      parts.push(part.text)
    }
  }
  const text = parts.join('\n').trim()
  if (!text || text.includes(key)) throw Error('BAD_AGENT_RESPONSE')
  return { text }
}

function responses(model, input, session) {
  const body = { model, input, store: false, stream: true }
  if (session) {
    if (session.instructions) body.instructions = session.instructions
    body.input = [...input, ...session.history]
    if (!session.answerOnly) body.tools = session.tools.map(tool => ({ ...tool, type: 'function' }))
  }
  return {
    path: '/v1/responses', body,
    json: session ? undefined : textOnly,
    event(event, key) {
      if (session && (['response.incomplete', 'response.cancelled'].includes(event.type) ||
          (event.type === 'response.completed' && ['incomplete', 'cancelled'].includes(event.response?.status))))
        throw Error('AGENT_INCOMPLETE')
      if (typeof event.type !== 'string' || event.error ||
          ['error', 'response.failed', 'response.incomplete', 'response.cancelled'].includes(event.type)) throw Error()
      if (event.type === 'response.completed') {
        if (!session) return { result: textOnly(event.response, key) }
        const { status, output, usage, error } = event.response
        if (status !== 'completed' || error || !Array.isArray(output)) throw Error()
        const calls = [], messages = [], native = []
        for (const item of output) {
          if (['incomplete', 'cancelled'].includes(item.status)) throw Error('AGENT_INCOMPLETE')
          if (item.type === 'reasoning') {
            if (typeof item.encrypted_content === 'string') native.push({
              type: 'reasoning', encrypted_content: item.encrypted_content, summary: [],
            })
            continue
          }
          if (item.type === 'message') {
            messages.push(item)
            native.push(item)
            continue
          }
          const { name, call_id: id } = item
          if (item.type !== 'function_call' || typeof id !== 'string' || !id.trim() ||
              !session.tools.some(tool => tool.name === name) || typeof item.arguments !== 'string' ||
              (item.status !== undefined && item.status !== 'completed')) throw Error()
          const args = JSON.parse(item.arguments)
          if (!args || typeof args !== 'object' || Array.isArray(args)) throw Error()
          calls.push({ name, id, args })
          native.push({ type: 'function_call', name, call_id: id, arguments: item.arguments })
        }
        return { result: {
          text: messages.length ? textOnly({ output: messages }, key).text : '',
          calls, inputTokens: usage?.input_tokens, outputTokens: usage?.output_tokens,
          continuation: results => [...native, ...calls.map(({ id }) => ({
            type: 'function_call_output', call_id: id, output: JSON.stringify(results.get(id)),
          }))],
        } }
      }
      if (event.type === 'response.output_item.added' || event.type === 'response.output_item.done') {
        if (session && event.item?.type === 'function_call') return {}
        if (!['message', 'reasoning'].includes(event.item?.type)) throw Error()
      }
      if (event.type !== 'response.output_text.delta') return {}
      if (typeof event.delta !== 'string') throw Error()
      return { delta: event.delta }
    },
  }
}
module.exports = responses
