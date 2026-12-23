const { origin, fetchModels, readJson } = require('./transport.cjs')
const { validLocalId } = require('./h3Submit.cjs')

const exact = (value, fields) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field))

function valid(job) {
  if (!exact(job, ['accountId', 'localId', 'model', 'input']) || !validLocalId(job.accountId) ||
      !validLocalId(job.localId) || !['gpt-6-astra', 'gpt-6.1-sol'].includes(job.model) ||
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

function createAgentText(request, selectedKey, lifetime) {
  const pending = new Map()
  return {
    cancelAgentText(id) {
      pending.get(id)?.abort()
    },
    async submitAgentText(job) {
      if (!valid(job) || pending.has(job.localId)) throw Error('BAD_REQUEST')
      const { localId, accountId, model, input } = job
      const key = selectedKey(accountId)
      const login = lifetime()
      const controller = new AbortController()
      const deadline = AbortSignal.timeout(120000)
      const signal = AbortSignal.any([controller.signal, login, deadline])
      pending.set(localId, controller)
      function check() {
        if (login.aborted || selectedKey(accountId) !== key) throw Error('STALE_PROFILE')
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
            body: JSON.stringify({ model, input, store: false, stream: false }),
          })
        } catch { throw Error('AGENT_RESULT_UNKNOWN') }
        check()
        if (!response.ok || response.redirected) {
          await response.body?.cancel().catch(() => {})
          const codes = { 401: 'UNAUTHORIZED', 402: 'INSUFFICIENT_BALANCE', 403: 'FORBIDDEN', 429: 'RATE_LIMITED' }
          throw Error(codes[response.status] || 'AGENT_RESULT_UNKNOWN')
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
