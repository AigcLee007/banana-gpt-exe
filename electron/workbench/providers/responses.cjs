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

function responses(model, input) {
  return {
    path: '/v1/responses', body: { model, input, store: false, stream: true },
    json: textOnly,
    event(event, key) {
      if (typeof event.type !== 'string' || event.error ||
          ['error', 'response.failed', 'response.incomplete', 'response.cancelled'].includes(event.type)) throw Error()
      if (event.type === 'response.completed') return { result: textOnly(event.response, key) }
      if (event.type === 'response.output_item.added' || event.type === 'response.output_item.done') {
        if (!['message', 'reasoning'].includes(event.item?.type)) throw Error()
      }
      if (event.type !== 'response.output_text.delta') return {}
      if (typeof event.delta !== 'string') throw Error()
      return { delta: event.delta }
    },
  }
}
module.exports = responses
