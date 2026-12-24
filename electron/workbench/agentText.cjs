const { origin, fetchModels, readJson } = require('./transport.cjs')
const { validLocalId } = require('./h3Submit.cjs')


const exact = (value, fields) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field))

function valid(job) {
  if (!exact(job, ['accountId', 'localId', 'model', 'input']) || !validLocalId(job.accountId) ||
      !validLocalId(job.localId) || typeof job.model !== 'string' ||
      !Array.isArray(job.input) || job.input.length > 101 || job.input.length % 2 !== 1) return false
  let size = 0
  for (const [index, item] of job.input.entries()) {
    if (!exact(item, ['role', 'content']) || item.role !== (index % 2 ? 'assistant' : 'user') ||
        typeof item.content !== 'string' || !item.content.trim()) return false
    size += Buffer.byteLength(item.content)
    if (size > 512 * 1024) return false
  }
  return true
}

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

async function readStream(response, key, signal, publish) {
  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const cancel = () => { void reader.cancel().catch(() => {}) }
  signal.addEventListener('abort', cancel, { once: true })
  let buffer = '', preview = '', held = '', bytes = 0
  try {
    while (!signal.aborted) {
      const { done, value } = await reader.read()
      if (done || signal.aborted || (bytes += value.byteLength) > 8 * 1024 * 1024) throw Error()
      buffer += decoder.decode(value, { stream: true })
      const blocks = buffer.split(/\r?\n\r?\n/)
      buffer = blocks.pop()
      if (buffer.length > 1024 * 1024) throw Error()
      for (const block of blocks) {
        if (signal.aborted || block.length > 1024 * 1024) throw Error()
        const data = block.split(/\r?\n/).filter(line => line.startsWith('data:'))
          .map(line => line.slice(5).trimStart()).join('\n')
        if (!data) continue
        const event = JSON.parse(data)
        if (typeof event.type !== 'string' || event.error ||
            ['error', 'response.failed', 'response.incomplete', 'response.cancelled'].includes(event.type)) throw Error()
        if (event.type === 'response.completed') {
          const result = textOnly(event.response, key)
          if (preview && preview.trim() !== result.text) throw Error()
          return result
        }
        if (event.type === 'response.output_item.added' || event.type === 'response.output_item.done') {
          if (!['message', 'reasoning'].includes(event.item?.type)) throw Error()
        }
        if (event.type !== 'response.output_text.delta') continue
        if (typeof event.delta !== 'string') throw Error()
        preview += event.delta
        if (preview.length > 1024 * 1024) throw Error()
        // Keep any suffix that could be the start of an echoed credential across events.
        const text = held + event.delta
        if (text.includes(key)) throw Error()
        let split = text.indexOf(key[0], Math.max(0, text.length - key.length + 1))
        while (split >= 0 && !key.startsWith(text.slice(split))) split = text.indexOf(key[0], split + 1)
        held = split < 0 ? '' : text.slice(split)
        const safe = text.slice(0, text.length - held.length)
        if (safe) publish(safe)
      }
    }
    throw Error()
  } catch {
    throw Error('BAD_AGENT_RESPONSE')
  } finally {
    signal.removeEventListener('abort', cancel)
    cancel()
    reader.releaseLock()
  }
}

function createAgentText(request, selection) {
  const pending = new Map()
  return {
    cancelAgentText(id) {
      pending.get(id)?.abort()
    },
    async submitAgentText(job, publish = () => {}) {
      if (!valid(job) || pending.has(job.localId)) throw Error('BAD_REQUEST')
      const { localId, accountId, model, input } = job
      const { key, routes, signal: login } = selection(accountId)
      const route = routes.find(row => row.modelId === model)
      if (!route || route.protocol !== 'responses') throw Error('BAD_REQUEST')
      const controller = new AbortController()
      const deadline = AbortSignal.timeout(120000)
      const signal = AbortSignal.any([controller.signal, login, deadline])
      pending.set(localId, controller)
      function check() {
        if (login.aborted && login.reason === 'navigation') throw Error('AGENT_INTERRUPTED')
        if (login.aborted || selection(accountId).key !== key) throw Error('STALE_PROFILE')
        if (controller.signal.aborted) throw Error('AGENT_CANCELLED')
        if (deadline.aborted) throw Error('TIMEOUT')
      }
      try {
        const models = await fetchModels(key, request, signal)
        check()
        if (!models.some(item => item.id === model)) throw Error('MODEL_UNAVAILABLE')
        let response
        try {
          response = await request(origin + '/v1/responses', {
            method: 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store', signal,
            headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
            body: JSON.stringify({ model, input, store: false, stream: true }),
          })
        } catch { throw Error('AGENT_RESULT_UNKNOWN') }
        check()
        if (!response.ok || response.redirected) {
          await response.body?.cancel().catch(() => {})
          const codes = { 401: 'UNAUTHORIZED', 402: 'INSUFFICIENT_BALANCE', 403: 'FORBIDDEN', 429: 'RATE_LIMITED' }
          throw Error(codes[response.status] || 'AGENT_RESULT_UNKNOWN')
        }
        if (response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() === 'text/event-stream') {
          const result = await readStream(response, key, signal, publish)
          check()
          return result
        }
        const data = await readJson(response, deadline, 'BAD_AGENT_RESPONSE')
        check()
        return textOnly(data, key)
      } catch (error) {
        check()
        throw error
      } finally {
        pending.delete(localId)
      }
    },
  }
}
module.exports = { createAgentText }
