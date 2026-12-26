module.exports = function gemini(model, input, session) {
  const contents = input.map(({ role, content }) => ({
    role: role === 'assistant' ? 'model' : 'user', parts: [{ text: content }],
  }))
  const native = [], calls = []
  const body = { contents, generationConfig: { candidateCount: 1 } }
  if (session) {
    contents.push(...session.history)
    if (session.instructions) body.systemInstruction = { parts: [{ text: session.instructions }] }
    // The alternative parameters field only accepts the OpenAPI subset.
    if (!session.answerOnly) body.tools = [{ functionDeclarations: session.tools.map(({ parameters, ...tool }) =>
      session.instructions ? { ...tool, parametersJsonSchema: parameters } : { ...tool, parameters }) }]
  }
  let text = '', finished = false
  return {
    path: `/v1beta/models/${model}:streamGenerateContent?alt=sse`,
    body,
    event(frame) {
      if (finished || frame.error || frame.promptFeedback?.blockReason || !Array.isArray(frame.candidates) ||
          frame.candidates.length !== 1) throw Error()
      const [candidate] = frame.candidates
      const { content, finishReason, index = 0 } = candidate
      if (session && finishReason === 'MAX_TOKENS') throw Error('AGENT_INCOMPLETE')
      if (index !== 0 || (finishReason !== undefined && finishReason !== 'STOP') ||
          (content?.role !== undefined && content.role !== 'model')) throw Error()
      const parts = content?.parts ?? []
      if (!Array.isArray(parts) || (!parts.length && !finishReason)) throw Error()
      let delta = ''
      for (const part of parts) {
        if (session) {
          if (part?.thoughtSignature !== undefined && typeof part.thoughtSignature !== 'string') throw Error()
          native.push(part)
          if (part?.functionCall) {
            // Empty argument objects may be omitted. Keep the signed part
            // unchanged and still validate the input against the local schema.
            const { name, args = {}, id } = part.functionCall
            if (Object.keys(part).some(k => !['functionCall', 'thoughtSignature'].includes(k)) ||
                Object.keys(part.functionCall).some(k => !['name', 'args', 'id'].includes(k)) ||
                !session.tools.some(tool => tool.name === name) || !args || typeof args !== 'object' ||
                Array.isArray(args) || (id !== undefined && (typeof id !== 'string' || !id.trim()))) throw Error()
            const local = id ?? `local:${session.history.length}:${calls.length}`
            if (calls.some(call => call.id === local)) throw Error()
            calls.push({ id: local, name, args, nativeId: id })
            continue
          }
        }
        if (typeof part?.text !== 'string' || (part.thought !== undefined && typeof part.thought !== 'boolean') ||
            Object.keys(part).some(k => !['text', 'thought', 'thoughtSignature'].includes(k))) throw Error()
        if (!part.thought) delta += part.text
      }
      finished = finishReason === 'STOP'
      if (!session) return { delta, done: finished }
      text += delta
      if (!finished) return { delta }
      const usage = frame.usageMetadata
      return { delta, result: {
        text: text.trim(), calls, inputTokens: usage?.promptTokenCount,
        outputTokens: Number.isSafeInteger(usage?.totalTokenCount)
          ? usage.totalTokenCount - usage.promptTokenCount : undefined,
        continuation: results => [
          { role: 'model', parts: native },
          { role: 'user', parts: calls.map(({ name, id, nativeId }) => ({
            functionResponse: { name, ...(nativeId ? { id: nativeId } : {}), response: results.get(id) },
          })) },
        ],
      } }
    },
  }
}
