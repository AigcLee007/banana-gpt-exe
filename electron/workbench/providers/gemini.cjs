module.exports = function gemini(model, input) {
  const contents = input.map(({ role, content }) => ({
    role: role === 'assistant' ? 'model' : 'user', parts: [{ text: content }],
  }))
  return {
    path: `/v1beta/models/${model}:streamGenerateContent?alt=sse`,
    body: { contents, generationConfig: { candidateCount: 1 } },
    event(frame) {
      if (frame.error || frame.promptFeedback?.blockReason || !Array.isArray(frame.candidates) ||
          frame.candidates.length !== 1) throw Error()
      const [candidate] = frame.candidates
      const { content, finishReason, index = 0 } = candidate
      if (index !== 0 || (finishReason !== undefined && finishReason !== 'STOP') ||
          (content?.role !== undefined && content.role !== 'model')) throw Error()
      const parts = content?.parts ?? []
      if (!Array.isArray(parts) || (!parts.length && !finishReason)) throw Error()
      let delta = ''
      for (const part of parts) {
        if (typeof part?.text !== 'string' || (part.thought !== undefined && typeof part.thought !== 'boolean') ||
            Object.keys(part).some(k => !['text', 'thought', 'thoughtSignature'].includes(k))) throw Error()
        if (!part.thought) delta += part.text
      }
      return { delta, done: finishReason === 'STOP' }
    },
  }
}
