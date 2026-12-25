// All three native protocols require their own terminal event. A closed
// connection, including a bare SSE [DONE], is not permission to run a tool.
const mib = 1024 * 1024
const invalid = () => { throw Error('BAD_AGENT_RESPONSE') }
const incomplete = () => { throw Error('AGENT_INCOMPLETE') }

function httpError(status) {
  const codes = { 401: 'UNAUTHORIZED', 402: 'INSUFFICIENT_BALANCE', 403: 'FORBIDDEN',
    429: 'RATE_LIMITED', 503: 'AGENT_SERVICE_UNAVAILABLE' }
  return codes[status] || (status >= 500 && status < 600 ? 'AGENT_GATEWAY_ERROR' : 'AGENT_RESULT_UNKNOWN')
}

async function readEvents(response, signal, consume) {
  if (!response.ok || response.redirected || !response.body ||
      response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'text/event-stream') {
    void response.body?.cancel().catch(() => {})
    throw Error(response.ok ? 'BAD_AGENT_RESPONSE' : httpError(response.status))
  }
  const reader = response.body.getReader()
  const cancel = () => { void reader.cancel().catch(() => {}) }
  signal.addEventListener('abort', cancel, { once: true })
  const decoder = new TextDecoder('utf8', { fatal: true })
  let buffer = '', bytes = 0
  try {
    while (!signal.aborted) {
      const { done, value } = await reader.read().catch(incomplete)
      if (done) incomplete()
      if (signal.aborted || (bytes += value.byteLength) > 8 * mib) invalid()
      try { buffer += decoder.decode(value, { stream: true }) } catch { invalid() }
      const blocks = buffer.split(/\r?\n\r?\n/)
      buffer = blocks.pop()
      if (buffer.length > mib) invalid()
      for (const block of blocks) {
        if (signal.aborted || block.length > mib) invalid()
        const data = block.split(/\r?\n/).filter(line => line.startsWith('data:'))
          .map(line => line.slice(5).trimStart()).join('\n')
        if (!data) continue
        if (data.trim() === '[DONE]') incomplete()
        let frame
        try { frame = JSON.parse(data) } catch { invalid() }
        const result = consume(frame)
        if (result) return result
      }
    }
    invalid()
  } finally {
    signal.removeEventListener('abort', cancel)
    cancel()
    reader.releaseLock()
  }
}

module.exports = { readEvents, httpError, incomplete }
