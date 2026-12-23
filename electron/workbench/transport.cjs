// This is the sole supported endpoint. No URL, method or headers from the renderer.
const origin = 'https://vip.aittco.com'
const maxBytes = 1024 * 1024

async function fetchModels(key, request = globalThis.fetch, signal) {
  if (typeof key !== 'string' || !/^[!-~]{1,8192}$/.test(key)) throw Error('BAD_REQUEST')
  const deadline = AbortSignal.timeout(15000)
  let response
  try {
    response = await request(origin + '/v1/models', {
      method: 'GET', redirect: 'error', credentials: 'omit',
      headers: { Authorization: 'Bearer ' + key },
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    })
  } catch {
    throw Error(deadline.aborted ? 'TIMEOUT' : 'NETWORK_ERROR')
  }
  if (!response.ok || response.redirected) {
    await response.body?.cancel().catch(() => {})
    const codes = {401:'UNAUTHORIZED', 402:'INSUFFICIENT_BALANCE', 403:'FORBIDDEN', 429:'RATE_LIMITED'}
    throw Error(codes[response.status] || 'NETWORK_ERROR')
  }
  try {
    const chunks = []
    let length = 0
    for await (const chunk of response.body) {
      length += chunk.byteLength
      if (length > maxBytes) throw Error()
      chunks.push(chunk)
    }
    const { data } = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!Array.isArray(data) || data.length > 10000) throw Error()
    const ids = new Set()
    for (const item of data) {
      if (typeof item?.id !== 'string' || !item.id.trim() || item.id.length > 256) throw Error()
      ids.add(item.id)
    }
    return [...ids].map(id => ({ id }))
  } catch {
    throw Error(deadline.aborted ? 'TIMEOUT' : 'BAD_CATALOG')
  }
}

module.exports = { origin, fetchModels }
