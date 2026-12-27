const { createHash } = require('node:crypto')
const { isDeepStrictEqual } = require('node:util')
const { compileTools, closing } = require('./general.cjs')

const { readEvents, incomplete } = require('./agentStream.cjs')
const mib = 1024 * 1024
const record = x => x && typeof x === 'object' && !Array.isArray(x)
const invalid = () => { throw Error('BAD_AGENT_RESPONSE') }

// Project the wire transcript anew after each compaction. Keep the latest
// exact page in full, never suppress an authorized read or cache it on disk.
function wireHistory(history) {
  const reads = new Map(history.filter(x => x.type === 'function_call' && x.name === 'read_file')
    .map(x => [x.call_id, x.arguments]))
  const searches = new Set(history.filter(x => x.type === 'function_call' && x.name === 'search_project')
    .map(x => x.call_id))
  const pages = new Map()
  const visible = []
  const wire = history.slice()
  for (let i = wire.length - 1; i >= 0; i--) {
    const item = wire[i]
    if (item.type !== 'function_call_output' || !reads.has(item.call_id) || item.output.length < 640) continue
    const page = JSON.parse(item.output)
    if (page.error || !page.version || !page.path || !page.text) continue
    const key = reads.get(item.call_id) + '\0' + item.output
    const latest = pages.get(key)
    if (latest) wire[i] = { ...item, output: JSON.stringify({ identicalRead: latest }) }
    else {
      pages.set(key, item.call_id)
      if (typeof page.text === 'string') visible.push({ ...page, id: item.call_id })
    }
  }
  // A parallel search and read often contain the very same source. Keep
  // every hit, offset, version and excerpt. Only reference text still present
  // in this request, never a discarded page or a previous file revision.
  if (visible.length && searches.size) for (const [index, item] of wire.entries()) {
    if (item.type !== 'function_call_output' || !searches.has(item.call_id)) continue
    const result = JSON.parse(item.output)
    if (result.error || !Array.isArray(result.matches)) continue
    let changed = false
    for (const hit of result.matches) {
      if (typeof hit.context !== 'string' || hit.context.length < 320) continue
      const page = visible.find(p => p.path === hit.path && p.version === hit.version && p.text.includes(hit.context))
      if (!page) continue
      delete hit.context
      hit.contextInRead = page.id
      changed = true
    }
    if (changed) wire[index] = { ...item, output: JSON.stringify(result) }
  }
  return wire
}

function createSession({ model, input, instructions, tools,
  assertSafe, holdSuffix, onUsage, answerOnly, flow, pulse }) {
  const validators = compileTools(tools)
  let offered = validators
  const history = [], seen = new Set(), pending = new Map(), inflight = new Set(), outputs = new Map(), visible = []
  let finalRequest = false, inputTokens = 0, outputTokens = 0, rounds = 0, complete = false, requested = false

  // Hold all calls until the complete batch, its bill and arguments are validated.
  // A partial, malformed or over-budget stream can never trigger item/tool/call.
  function finish(response, preview, emit) {
    if (['incomplete', 'cancelled'].includes(response?.status)) incomplete()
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
      if (['incomplete', 'cancelled'].includes(item?.status)) incomplete()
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
        history.push({ role: 'assistant', content: text,
          ...(['commentary', 'final_answer'].includes(item.phase) && { phase: item.phase }) })
      } else if (item.type === 'function_call') {
        const { call_id: id, name, arguments: raw } = item
        if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,256}$/.test(id) || seen.has(id) ||
            item.namespace != null || typeof raw !== 'string' || Buffer.byteLength(raw) > 65536) invalid()
        let args
        try { args = JSON.parse(raw) } catch { throw Error('BAD_TOOL_ARGUMENTS') }
        if (!record(args) || offered.get(name)?.(args) !== true) throw Error('BAD_TOOL_ARGUMENTS')
        assertSafe?.(JSON.stringify({ id, name, args }))
        seen.add(id)
        batch.push({ id, name, args, raw })
        history.push({ type: 'function_call', name, call_id: id, arguments: raw })
      } else invalid()
    }
    const text = parts.join('')
    if ((!batch.length && !text.trim()) || (preview && preview !== text)) invalid()
    assertSafe?.(text)
    if (batch.length) rounds++
    if (batch.length && finalRequest) throw Error('TOOL_BUDGET')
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
        for (const [id, { echo }] of outputs) {
          const replies = raw.input.filter(x => x?.type === 'function_call_output' && x.call_id === id)
          if (replies.length !== 1 || replies[0].output !== echo) invalid()
        }
        for (const [id, { output }] of outputs) {
          history.push({ type: 'function_call_output', call_id: id, output })
        }
        outputs.clear()
      } else if (rounds) invalid()
      requested = true
      const prepared = flow?.prepare(input, history) ?? input
      const transcript = flow?.nativeEdit ? wireHistory(history) : history
      finalRequest = answerOnly?.() === true
      if (finalRequest) return structuredClone({ model, instructions: closing, stream: true, store: false,
        input: [...prepared, ...transcript] })
      const focus = flow?.deliveryFocus?.() && validators.has('edit_file') && validators.has('update_plan')
      let available = focus ? tools.filter(t => t.name === 'edit_file' || t.name === 'update_plan') : tools
      if (focus && flow.documentDecision?.()) {
        // A normal progress save used to reopen the inspection loop. Require
        // an explicit decision, without changing the next turn's tool schema.
        const plan = structuredClone(available.find(t => t.name === 'update_plan'))
        plan.description = '确认交付或说明仍须核验的具体待办。保留原计划步骤和顺序。'
        plan.parameters.properties.review = { type: 'string', enum: ['docs_only', 'reopen'],
          description: 'docs_only 仅在交付完整、文档不影响验证且用户不要求复验时使用。否则用 reopen 保留待办并恢复工具。' }
        plan.parameters.required = ['steps', 'review']
        available = [plan]
      }
      offered = focus ? compileTools(available) : validators
      return structuredClone({ model, instructions: flow?.instructions?.(instructions) ?? instructions, stream: true, store: false,
        input: [...prepared, ...transcript], tools: available.map(({ name, description, parameters }) =>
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
        pulse?.()
        if (['response.incomplete', 'response.cancelled'].includes(event?.type)) incomplete()
        if (!record(event) || typeof event.type !== 'string' || event.error ||
            ['error', 'response.failed'].includes(event.type)) invalid()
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
      // The native bridge echoes all prior results even after provider compaction.
      // Validate a short receipt on that local hop. Only the host supplies model content.
      const echo = Buffer.byteLength(text) > 128
        ? 'workbench:' + createHash('sha256').update(id).update('\0').update(text).digest('hex')
        : text
      outputs.set(id, { output: text, echo })
      if (!pending.size && !inflight.size) requested = false
      return { contentItems: [{ type: 'inputText', text: echo }], success: true }
    },
    result() {
      if (!complete || pending.size || inflight.size || outputs.size) invalid()
      return { text: visible.join('\n'), inputTokens, outputTokens, toolCalls: seen.size }
    },
  }
}
module.exports = { createSession }
