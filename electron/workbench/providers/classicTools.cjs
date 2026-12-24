const names = ['generate_image', 'generate_image_batch', 'continue_generation']

function validInput(item) {
  if (item?.type === 'function_call') return names.includes(item.name) && typeof item.arguments === 'string'
  if (item?.type === 'function_call_output') return typeof item.output === 'string'
  if (!['user', 'assistant', 'system'].includes(item?.role)) return false
  return typeof item.content === 'string' || (Array.isArray(item.content) && item.content.every(part =>
    (['input_text', 'output_text', 'text'].includes(part?.type) && typeof part.text === 'string') ||
    (part?.type === 'input_image' && typeof part.image_url === 'string' &&
      /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(part.image_url))))
}

module.exports = function classicTools({ model, input, instructions, tools }) {
  if (typeof instructions !== 'string' || !instructions || !Array.isArray(input) || !input.length ||
      !input.every(validInput) || !Array.isArray(tools) ||
      (tools.length && (tools.length !== names.length || !tools.every((tool, i) =>
        tool?.type === 'function' && tool.name === names[i] && tool.strict === true)))) throw Error('BAD_REQUEST')
  const body = { model, instructions, input, reasoning: { effort: 'high' },
    ...(tools.length ? { tools } : { max_output_tokens: 32 }) }
  if (Buffer.byteLength(JSON.stringify(body)) > 32 * 1024 * 1024) throw Error('BAD_REQUEST')
  return {
    path: '/v1/responses', body,
    json(data, key) {
      const bad = () => { throw Error('BAD_AGENT_RESPONSE') }
      if (data?.status !== 'completed' || data.error || !Array.isArray(data.output)) bad()
      const calls = new Set(input.filter(item => item.type === 'function_call').map(item => item.call_id))
      const output = []
      for (const item of data.output) {
        if (item?.type === 'reasoning') continue
        if (item?.type === 'message' && item.role === 'assistant' && Array.isArray(item.content)) {
          const content = item.content.map(part => {
            if (part?.type !== 'output_text' || typeof part.text !== 'string') bad()
            return { type: 'output_text', text: part.text }
          })
          if (content.some(part => part.text.trim())) output.push({ type: 'message', role: 'assistant', content })
        } else if (tools.length && item?.type === 'function_call' && names.includes(item.name)) {
          const { name, call_id, arguments: args } = item
          if (typeof call_id !== 'string' || !call_id.trim() || calls.has(call_id) || typeof args !== 'string' ||
              (item.status && item.status !== 'completed')) bad()
          try { JSON.parse(args) } catch { bad() }
          calls.add(call_id)
          output.push({ type: 'function_call', name, call_id, arguments: args })
        } else bad()
      }
      if (!output.length || JSON.stringify(output).includes(key) ||
          output.flatMap(item => item.content || []).map(part => part.text).join('').includes(key)) bad()
      return { output }
    },
  }
}
