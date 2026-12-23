// Fixed site GET requests only. No URL, method or headers from the renderer.
const origin = 'https://vip.aittco.com'
const maxBytes = 1024 * 1024

async function readSite(path, key, request, signal, invalid) {
  if (typeof key !== 'string' || !/^[!-~]{1,8192}$/.test(key)) throw Error('BAD_REQUEST')
  const deadline = AbortSignal.timeout(15000)
  let response
  try {
    response = await request(origin + path, {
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
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw Error(deadline.aborted ? 'TIMEOUT' : invalid)
  }
}

async function fetchModels(key, request = globalThis.fetch, signal) {
  const result = await readSite('/v1/models', key, request, signal, 'BAD_CATALOG')
  try {
    const { data } = result
    if (!Array.isArray(data) || data.length > 10000) throw Error()
    const ids = new Set()
    for (const item of data) {
      if (typeof item?.id !== 'string' || !item.id.trim() || item.id.length > 256) throw Error()
      ids.add(item.id)
    }
    return [...ids].map(id => ({ id }))
  } catch {
    throw Error('BAD_CATALOG')
  }
}


function validH3(task) {
  return task && typeof task === 'object' && !Array.isArray(task) &&
    Object.keys(task).length === 4 &&
    ['localId','profileId','remoteId'].every(field => Object.hasOwn(task, field) &&
      typeof task[field] === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(task[field])) &&
    Object.hasOwn(task,'apiKey') && typeof task.apiKey === 'string' && /^[!-~]{1,8192}$/.test(task.apiKey)
}

async function fetchH3(remoteId, key, request, signal) {
  if (typeof remoteId !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/.test(remoteId)) throw Error('BAD_REQUEST')
  const data = await readSite('/v1/videos/' + remoteId, key, request, signal, 'BAD_VIDEO')
  const statuses = {queued:'queued', in_progress:'running', completed:'succeeded', failed:'failed'}
  if (typeof data?.status !== 'string' || !Object.hasOwn(statuses, data.status) ||
      (data.id !== undefined && data.id !== remoteId)) throw Error('BAD_VIDEO')
  const progress = Number.isFinite(data.progress) ? Math.max(0, Math.min(100, data.progress)) : 0
  return {status: statuses[data.status], progress}
}

module.exports = { origin, fetchModels, fetchH3, validH3 }
