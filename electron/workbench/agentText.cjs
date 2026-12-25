const { origin, fetchModels, readJson } = require('./transport.cjs')
const { createHash } = require('node:crypto')
const { validLocalId } = require('./h3Submit.cjs')
const classicTools = require('./providers/classicTools.cjs')
const { runTools } = require('./general.cjs')

const providers = {
  responses: require('./providers/responses.cjs'),
  messages: require('./providers/messages.cjs'),
  gemini: require('./providers/gemini.cjs'),
}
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

function holdSuffix(text, key) {
  let split = text.indexOf(key[0], Math.max(0, text.length - key.length + 1))
  while (split >= 0 && !key.startsWith(text.slice(split))) split = text.indexOf(key[0], split + 1)
  return split < 0 ? 0 : text.length - split
}

// Only the short digest can cross the main-process boundary. A status code
// means that headers arrived, not that the generation finished or was billed.
function receipt(response, key) {
  const result = { http: response.status }
  for (const header of ['x-oneapi-request-id', 'x-request-id']) {
    const id = response.headers.get(header)
    if (!id || id.includes(key) || !/^[a-zA-Z0-9._:-]{8,160}$/.test(id)) continue
    result.digest = createHash('sha256').update(id).digest('hex').slice(0, 16)
    break
  }
  return result
}

async function readStream(response, key, signal, publish, provider) {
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
        const { delta = '', result, done } = provider.event(event, key)
        if (typeof delta !== 'string') throw Error()
        if (result) {
          if ((preview || delta) && (preview + delta).trim() !== result.text) throw Error()
          if ((held + delta).includes(key) || result.text.includes(key)) throw Error()
          if (held || delta) publish(held + delta)
          return result
        }
        preview += delta
        if (preview.length > 1024 * 1024) throw Error()
        // Keep any suffix that could be the start of an echoed credential across events.
        const text = held + delta
        if (text.includes(key)) throw Error()
        held = text.slice(text.length - holdSuffix(text, key))
        const safe = text.slice(0, text.length - held.length)
        if (safe) publish(safe)
        if (done) {
          if (!preview.trim()) throw Error()
          return { text: preview.trim() }
        }
      }
    }
    throw Error()
  } catch (error) {
    if (error?.message === 'CHECKPOINT_FAILED') throw error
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
    async submitAgentText(job, publish = () => {}, toolConfig) {
      const classic = exact(job, ['accountId', 'imageId', 'localId', 'model', 'input', 'instructions', 'tools']) &&
        validLocalId(job.imageId) && validLocalId(job.accountId) && validLocalId(job.localId)
      if ((!classic && !valid(job)) || pending.has(job.localId)) throw Error('BAD_REQUEST')
      const { localId, accountId, model, input } = job
      const { key, routes, signal: login } = selection(accountId, classic ? job.imageId : undefined, toolConfig)
      const route = routes.find(row => row.modelId === model)
      if (!route || !Object.hasOwn(providers, route.protocol)) throw Error('BAD_REQUEST')
      if (toolConfig?.mode !== 'codex' && !route.engines.includes('general')) throw Error('BAD_REQUEST')
      if (toolConfig && classic) throw Error('BAD_REQUEST')
      const controller = new AbortController()
      const deadline = AbortSignal.timeout(toolConfig?.mode && toolConfig.mode !== 'chat' ? 300000 : 120000)
      const signal = AbortSignal.any([controller.signal, login, deadline])
      pending.set(localId, controller)
      function check() {
        if (login.aborted && login.reason === 'navigation') throw Error('AGENT_INTERRUPTED')
        if (login.aborted || selection(accountId).key !== key) throw Error('STALE_PROFILE')
        if (controller.signal.aborted) throw Error('AGENT_CANCELLED')
        if (deadline.aborted) throw Error('TIMEOUT')
      }
      function assertSafe(text) {
        if (typeof text !== 'string' || text.includes(key)) throw Error('BAD_AGENT_RESPONSE')
      }
      async function post(provider, requestSignal = signal) {
        check()
        const body = JSON.stringify(provider.body)
        if (toolConfig && Buffer.byteLength(body) > 1024 * 1024) throw Error('CONTEXT_LIMIT')
        if (toolConfig && body.includes(key)) throw Error('BAD_REQUEST')
        const models = await fetchModels(key, request, requestSignal)
        check()
        if (!models.some(item => item.id === model)) throw Error('MODEL_UNAVAILABLE')
        toolConfig?.onRequest?.()
        check()
        requestSignal.throwIfAborted()
        let response
        try {
          response = await request(origin + provider.path, {
            method: 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store', signal: requestSignal,
            headers: { ...provider.headers, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
            body,
          })
        } catch { throw Error('AGENT_RESULT_UNKNOWN') }
        try {
          check()
          if (toolConfig?.onResponse) toolConfig.onResponse(receipt(response, key))
        } catch (error) {
          void response.body?.cancel().catch(() => {})
          throw error
        }
        if (!response.ok || response.redirected) {
          await response.body?.cancel().catch(() => {})
          const codes = { 401: 'UNAUTHORIZED', 402: 'INSUFFICIENT_BALANCE', 403: 'FORBIDDEN',
            429: 'RATE_LIMITED', 503: 'AGENT_SERVICE_UNAVAILABLE' }
          throw Error(codes[response.status] || 'AGENT_RESULT_UNKNOWN')
        }
        return response
      }
      async function turn(session) {
        const provider = classic ? classicTools(job) : providers[route.protocol](model, input, session)
        const response = await post(provider)
        if (!classic && response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() === 'text/event-stream') {
          const result = await readStream(response, key, signal, session && !toolConfig.stream ? () => {} : publish, provider)
          check()
          return result
        }
        if (!provider.json) {
          await response.body?.cancel().catch(() => {})
          throw Error('BAD_AGENT_RESPONSE')
        }
        const data = await readJson(response, deadline, 'BAD_AGENT_RESPONSE')
        check()
        return provider.json(data, key)
      }
      try {
        if (toolConfig?.mode === 'codex') {
          const { core, instructions, tools, execute, maxCalls, maxRounds, maxTokens, onUsage } = toolConfig
          if (!core || route.protocol !== 'responses' || !route.engines.includes('codex')) throw Error('CODEX_UNAVAILABLE')
          const executable = await core.resolve()
          check()
          const result = await core.run({
            executable, instructions, model, input, tools, signal, publish, maxCalls, maxRounds, maxTokens, onUsage, assertSafe,
            holdSuffix: text => holdSuffix(text, key),
            async execute(call, lifetime) {
              check()
              assertSafe(JSON.stringify(call))
              const output = await execute(call, lifetime)
              check()
              assertSafe(JSON.stringify(output))
              return output
            },
            forward(body, lifetime) {
              if (body?.model !== model || body.stream !== true || body.store !== false) throw Error('BAD_REQUEST')
              return post({ body, path: '/v1/responses' }, AbortSignal.any([signal, lifetime]))
            },
          })
          check()
          assertSafe(result.text)
          return result
        }
        if (toolConfig && toolConfig.mode !== 'chat') return await runTools({ route, config: toolConfig, signal, check, turn, key })
        return await turn()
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
