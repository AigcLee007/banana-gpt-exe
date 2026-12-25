const { isDeepStrictEqual } = require('node:util')
const { compileTools } = require('./general.cjs')

const mib = 1024 * 1024
const record = x => x && typeof x === 'object' && !Array.isArray(x)
const invalid = () => { throw Error('BAD_AGENT_RESPONSE') }

// The upstream is a Responses SSE stream, never a JSON fallback or an error page.
async function readEvents(response, signal, consume) {
  if (!response.ok || response.redirected || !response.body ||
      response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'text/event-stream') {
    void response.body?.cancel().catch(() => {})
    const codes = { 401: 'UNAUTHORIZED', 402: 'INSUFFICIENT_BALANCE', 403: 'FORBIDDEN',
      429: 'RATE_LIMITED', 503: 'AGENT_SERVICE_UNAVAILABLE' }
    throw Error(codes[response.status] || (response.ok ? 'BAD_AGENT_RESPONSE' : 'AGENT_RESULT_UNKNOWN'))
  }
  const reader = response.body.getReader()
  const cancel = () => { void reader.cancel().catch(() => {}) }
  signal.addEventListener('abort', cancel, { once: true })
  const decoder = new TextDecoder('utf8', { fatal: true })
  let buffer = '', bytes = 0
  try {
    while (!signal.aborted) {
      let blocks
      try {
        const { done, value } = await reader.read()
        if (signal.aborted || done || (bytes += value.byteLength) > 8 * mib) invalid()
        blocks = (buffer + decoder.decode(value, { stream: true })).split(/\r?\n\r?\n/)
        buffer = blocks.pop()
        if (buffer.length > mib) invalid()
      } catch { invalid() }
      for (const block of blocks) {
        if (signal.aborted || block.length > mib) invalid()
        const data = block.split(/\r?\n/).filter(line => line.startsWith('data:'))
          .map(line => line.slice(5).trimStart()).join('\n')
        if (!data) continue
        let frame
        try { frame = JSON.parse(data) } catch { invalid() }
        if (consume(frame)) return
      }
    }
    invalid()
  } finally {
    signal.removeEventListener('abort', cancel)
    cancel()
    reader.releaseLock()
  }
}

function createSession({ model, input, instructions, tools, maxTokens, maxCalls, maxRounds,
  assertSafe, holdSuffix, onUsage }) {
  const validators = compileTools(tools)
  const history = [], seen = new Set(), pending = new Map(), inflight = new Set(), outputs = new Map(), visible = []
  let inputTokens = 0, outputTokens = 0, rounds = 0, complete = false, requested = false

  // Hold all calls until the complete batch, its bill and arguments are validated.
  // A partial, malformed or over-budget stream can never trigger item/tool/call.
  function finish(response, preview, emit) {
    if (response?.status !== 'completed' || response.error || !Array.isArray(response.output) ||
        (response.model != null && response.model !== model)) invalid()
    const { input_tokens: incoming, output_tokens: outgoing } = response.usage || {}
    if (![incoming, outgoing].every(x => Number.isSafeInteger(x) && x >= 0)) throw Error('TOOL_USAGE_UNKNOWN')
    inputTokens += incoming
    outputTokens += outgoing
    if (!Number.isSafeInteger(inputTokens + outputTokens)) throw Error('TOOL_USAGE_UNKNOWN')
    onUsage?.({ inputTokens, outputTokens })
    const batch = [], parts = []
    for (const item of response.output) {
      if (!record(item) || (item.status != null && item.status !== 'completed')) invalid()
      if (item.type === 'reasoning') {
        // Preserve only the opaque continuation for this turn, never a visible summary.
        if (typeof item.encrypted_content === 'string') history.push({
          type: 'reasoning', encrypted_content: item.encrypted_content, summary: [],
        })
      } else if (item.type === 'message') {
        if (item.role !== 'assistant' || !Array.isArray(item.content)) invalid()
        const text = item.content.map(part => {
          if (part?.type !== 'output_text' || typeof part.text !== 'string') invalid()
          return part.text
        }).join('')
        parts.push(text)
        history.push({ role: 'assistant', content: text })
      } else if (item.type === 'function_call') {
        const { call_id: id, name, arguments: raw } = item
        if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,256}$/.test(id) || seen.has(id) ||
            item.namespace != null || typeof raw !== 'string' || Buffer.byteLength(raw) > 65536) invalid()
        let args
        try { args = JSON.parse(raw) } catch { throw Error('BAD_TOOL_ARGUMENTS') }
        if (!record(args) || validators.get(name)?.(args) !== true) throw Error('BAD_TOOL_ARGUMENTS')
        assertSafe?.(JSON.stringify({ id, name, args }))
        seen.add(id)
        batch.push({ id, name, args, raw })
        history.push({ type: 'function_call', name, call_id: id, arguments: raw })
      } else invalid()
    }
    const text = parts.join('')
    if ((!batch.length && !text.trim()) || (preview && preview !== text)) invalid()
    assertSafe?.(text)
    const total = inputTokens + outputTokens
    if (total > maxTokens || seen.size > maxCalls ||
        (batch.length && (++rounds > maxRounds || total === maxTokens))) throw Error('TOOL_BUDGET')
    if (text) visible.push(text)
    complete = !batch.length
    for (const { id, name, args, raw } of batch) {
      pending.set(id, { id, name, args })
      emit({ type: 'response.output_item.done', item: {
        type: 'function_call', call_id: id, name, arguments: raw, status: 'completed',
      } })
    }
    return text
  }

  return {
    // Never forward CLI account data, environment messages, paths, headers or other tools.
    // Each further POST requires fresh, completed dynamic calls from the preceding response.
    request(raw) {
      if (requested || complete || pending.size || inflight.size || raw?.model !== model ||
          raw.stream !== true || raw.store !== false ||
          !Array.isArray(raw.input)) invalid()
      if (outputs.size) {
        for (const [id, output] of outputs) {
          const replies = raw.input.filter(x => x?.type === 'function_call_output' && x.call_id === id)
          if (replies.length !== 1 || replies[0].output !== output) invalid()
        }
        for (const [id, output] of outputs) {
          history.push({ type: 'function_call_output', call_id: id, output })
        }
        outputs.clear()
      } else if (rounds) invalid()
      requested = true
      return structuredClone({ model, instructions, stream: true, store: false,
        input: [...input, ...history], tools: tools.map(({ name, description, parameters }) =>
          ({ type: 'function', name, description, parameters })) })
    },
    async relay(response, signal, emit) {
      const id = `workbench_${rounds}`
      const meta = { id, model, object: 'response', created_at: Math.floor(Date.now() / 1000) }
      let preview = '', started = false, held = ''
      const message = { type: 'message', role: 'assistant', id: `msg_${rounds}` }
      function delta(text) {
        if (!started) {
          started = true
          emit({ type: 'response.output_item.added', output_index: 0,
            item: { ...message, status: 'in_progress', content: [] } })
        }
        emit({ type: 'response.output_text.delta', item_id: message.id, output_index: 0, content_index: 0, delta: text })
      }
      emit({ type: 'response.created', response: { ...meta, status: 'in_progress', output: [] } })
      await readEvents(response, signal, event => {
        if (!record(event) || typeof event.type !== 'string' || event.error ||
            ['error', 'response.failed', 'response.incomplete', 'response.cancelled'].includes(event.type)) invalid()
        if (event.type === 'response.output_text.delta') {
          if (typeof event.delta !== 'string' || (preview += event.delta).length > mib) invalid()
          const part = held + event.delta
          assertSafe?.(part)
          const keep = holdSuffix ? holdSuffix(part) : assertSafe ? part.length : 0
          if (!Number.isSafeInteger(keep) || keep < 0 || keep > part.length) invalid()
          if (keep < part.length) delta(part.slice(0, part.length - keep))
          held = part.slice(part.length - keep)
        }
        if (event.type !== 'response.completed') return false
        const calls = []
        const text = finish(event.response, preview, frame => calls.push(frame))
        if (text) {
          if (!preview) delta(text)
          else if (held) delta(held)
          emit({ type: 'response.output_item.done', output_index: 0,
            item: { ...message, status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] } })
        }
        for (const [index, frame] of calls.entries()) emit({ ...frame, output_index: index + Number(!!text) })
        emit({ type: 'response.completed', response: { ...meta, status: 'completed', output: [],
          usage: { input_tokens: event.response.usage.input_tokens, output_tokens: event.response.usage.output_tokens,
            total_tokens: event.response.usage.input_tokens + event.response.usage.output_tokens } } })
        return true
      })
    },
    take({ callId, tool, namespace, arguments: args }) {
      const call = pending.get(callId)
      if (!call || namespace != null || call.name !== tool || !isDeepStrictEqual(call.args, args))
        throw Error('BAD_TOOL_ARGUMENTS')
      pending.delete(callId)
      inflight.add(callId)
      return call
    },
    reply(id, value) {
      if (!inflight.has(id)) throw Error('BAD_TOOL_RESULT')
      let text
      try {
        text = JSON.stringify(value)
        if (!record(JSON.parse(text)) || Buffer.byteLength(text) > 65536) throw Error()
      } catch { throw Error('BAD_TOOL_RESULT') }
      assertSafe?.(text)
      inflight.delete(id)
      outputs.set(id, text)
      if (!pending.size && !inflight.size) requested = false
      return { contentItems: [{ type: 'inputText', text }], success: true }
    },
    result() {
      if (!complete || pending.size || inflight.size || outputs.size) invalid()
      return { text: visible.join('\n'), inputTokens, outputTokens, toolCalls: seen.size }
    },
  }
}
module.exports = { createSession }
