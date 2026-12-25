// Fixed site requests only. No URL, method or headers from the renderer.
const origin = 'https://vip.aittco.com'
const maxBytes = 1024 * 1024

async function siteGet(path, key, request, signal, deadline, content = false) {
  if (typeof key !== 'string' || !/^[!-~]{1,8192}$/.test(key)) throw Error('BAD_REQUEST')
  let response
  try {
    response = await request(origin + path, {
      method: 'GET', redirect: content ? 'manual' : 'error', credentials: 'omit',
      ...(path === '/v1/models' || path.startsWith('/v1/dashboard/billing/') ? { cache: 'no-store' } : {}),
      headers: { Authorization: 'Bearer ' + key },
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    })
  } catch {
    throw Error(deadline.aborted ? 'TIMEOUT' : 'NETWORK_ERROR')
  }
  if (!response.ok || response.redirected) {
    await response.body?.cancel().catch(() => {})
    if (content && (response.redirected || (response.status >= 300 && response.status < 400))) throw Error('VIDEO_REDIRECT')
    if (response.status === 404 && path.startsWith('/v1/videos/')) throw Error('VIDEO_NOT_FOUND')
    const codes = {401:'UNAUTHORIZED', 402:'INSUFFICIENT_BALANCE', 403:'FORBIDDEN', 429:'RATE_LIMITED'}
    throw Error(codes[response.status] || 'NETWORK_ERROR')
  }
  return response
}

async function readSite(path, key, request, signal, invalid) {
  const deadline = AbortSignal.timeout(15000)
  const response = await siteGet(path, key, request, signal, deadline)
  return readJson(response, deadline, invalid)
}

async function readJson(response, deadline, invalid) {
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


// Same units and field priority as queryApiKeyBalance in src/lib/api.ts.
// Missing or malformed bills must never appear as a real zero balance.
function billingPoints(payload, usdFields, centFields = []) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
      payload.error || payload.success === false) throw Error('BAD_BALANCE')
  for (const field of [...usdFields, ...centFields]) {
    const raw = payload[field]
    if (raw == null) continue
    if (typeof raw !== 'number' && !(typeof raw === 'string' && /^\d+(?:\.\d+)?$/.test(raw.trim())))
      throw Error('BAD_BALANCE')
    const usd = Number(raw) / (centFields.includes(field) ? 100 : 1)
    const points = Math.floor(usd * 12.5)
    if (!Number.isSafeInteger(points) || usd < 0) throw Error('BAD_BALANCE')
    return points
  }
  throw Error('BAD_BALANCE')
}

async function fetchBalance(key, request, signal) {
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  const end = [tomorrow.getFullYear(), tomorrow.getMonth() + 1, tomorrow.getDate()]
    .map(part => String(part).padStart(2, '0')).join('-')
  const cancel = new AbortController()
  const combined = AbortSignal.any([signal, cancel.signal])
  const get = path => readSite('/v1/dashboard/billing/' + path, key, request, combined, 'BAD_BALANCE')
  try {
    const [total, used] = await Promise.all([
      get('subscription').then(data => billingPoints(data,
        ['hard_limit_usd', 'system_hard_limit_usd', 'soft_limit_usd', 'total_quota_usd'])),
      get('usage?start_date=2023-01-01&end_date=' + end).then(data => billingPoints(data,
        ['used_amount_usd', 'total_usage_usd', 'total_amount_usd'], ['total_usage', 'used_amount', 'total_amount'])),
    ])
    return { total, used, remaining: Math.max(0, total - used) }
  } finally {
    cancel.abort()
  }
}

function validH3(task) {
  return task && typeof task === 'object' && !Array.isArray(task) &&
    Object.keys(task).length === 4 &&
    ['localId','profileId','remoteId'].every(field => Object.hasOwn(task, field) &&
      typeof task[field] === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(task[field])) &&
    task.profileId !== 'portal-managed' &&
    ((Object.hasOwn(task,'apiKey') && typeof task.apiKey === 'string' && /^[!-~]{1,8192}$/.test(task.apiKey)) ||
     (Object.hasOwn(task,'sealedH3') && typeof task.sealedH3 === 'string' &&
      task.sealedH3.length <= 32768 && /^v1:[A-Za-z0-9+/]+=*$/.test(task.sealedH3)))
}

function validH3Ids(ids) {
  return ids && typeof ids === 'object' && !Array.isArray(ids) && Object.keys(ids).length === 3 &&
    validH3({ ...ids, apiKey: 'validation-only' })
}

function validH3Submission(task) {
  return task && typeof task === 'object' && !Array.isArray(task) && Object.hasOwn(task, 'apiKey') &&
    validH3(task.remoteId === null ? { ...task, remoteId: 'pending' } : task)
}

async function fetchH3(remoteId, key, request, signal, requireId = false, rememberResult) {
  if (typeof remoteId !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/.test(remoteId)) throw Error('BAD_REQUEST')
  const reply = await readSite('/v1/videos/' + remoteId, key, request, signal, 'BAD_VIDEO')
  const data = reply?.data && typeof reply.data === 'object' ? { ...reply, ...reply.data } : reply
  const ids = [reply?.id, reply?.task_id, reply?.data?.id, reply?.data?.task_id].filter(value => value !== undefined)
  const statuses = {
    queued:'queued', pending:'queued', in_progress:'running', running:'running', processing:'running',
    completed:'succeeded', succeeded:'succeeded', success:'succeeded', failed:'failed', failure:'failed',
    error:'failed', expired:'failed', cancelled:'failed', canceled:'failed',
  }
  const raw = typeof data?.status === 'string' ? data.status.trim().toLowerCase() : ''
  const status = /^(failed|failure|error):/.test(raw) ? 'failed' : raw
  if (!Object.hasOwn(statuses, status) || (requireId && !ids.length) || ids.some(id => id !== remoteId)) throw Error('BAD_VIDEO')
  const progress = Number.isFinite(data.progress) ? Math.max(0, Math.min(100, data.progress)) : 0
  if (rememberResult && statuses[status] === 'succeeded') {
    const address = data.video_url ?? data.videoUrl ?? data.object
    if (typeof address === 'string' && address.length <= 8192 && /^https:\/\//i.test(address)) {
      try {
        const url = new URL(address)
        if (url.origin !== origin && !url.port && !url.username && !url.password &&
            /^[a-z0-9.-]+\.[a-z]{2,}$/.test(url.hostname) && !/\.(?:localhost|local|internal)$/.test(url.hostname) &&
            !address.includes(key) && !decodeURIComponent(address).includes(key)) rememberResult(url.href)
      } catch { /* Invalid links fall back to the site's authenticated content endpoint. */ }
    }
  }
  return {status: statuses[status], progress}
}

// Bound both the declared size and the decoded stream before crossing Electron IPC.
const maxVideoBytes = 128 * 1024 * 1024
async function fetchH3Content(remoteId, key, request, signal, resultUrl) {
  if (typeof remoteId !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/.test(remoteId)) throw Error('BAD_REQUEST')
  const deadline = AbortSignal.timeout(120000)
  let response
  if (resultUrl) {
    // This URL comes only from the authenticated poll, never from renderer IPC.
    try {
      response = await request(resultUrl, { method:'GET', credentials:'omit', redirect:'manual',
        signal: AbortSignal.any([deadline, signal]), cache:'no-store' })
    } catch { throw Error(deadline.aborted ? 'TIMEOUT' : 'NETWORK_ERROR') }
    if (!response.ok || response.redirected) {
      await response.body?.cancel().catch(() => {})
      throw Error(response.redirected || (response.status >= 300 && response.status < 400) ? 'VIDEO_REDIRECT' : 'NETWORK_ERROR')
    }
  } else response = await siteGet('/v1/videos/' + remoteId + '/content', key, request, signal, deadline, true)
  const declared = Number(response.headers.get('content-length'))
  if (declared > maxVideoBytes || response.status !== 200 || !response.body) {
    await response.body?.cancel().catch(() => {})
    throw Error(declared > maxVideoBytes ? 'VIDEO_TOO_LARGE' : 'BAD_CONTENT')
  }
  const chunks = []
  let length = 0
  try {
    for await (const chunk of response.body) {
      length += chunk.byteLength
      if (length > maxVideoBytes) break
      chunks.push(chunk)
    }
  } catch {
    throw Error(deadline.aborted ? 'TIMEOUT' : 'NETWORK_ERROR')
  }
  if (length > maxVideoBytes) throw Error('VIDEO_TOO_LARGE')
  if (declared && !response.headers.has('content-encoding') && length !== declared) throw Error('NETWORK_ERROR')
  const bytes = Buffer.concat(chunks, length)
  if (length >= 12 && bytes.toString('latin1', 4, 8) === 'ftyp' && bytes[0] === 0) return { mime:'video/mp4', bytes }
  if (length >= 8 && bytes.readUInt32BE() === 0x1a45dfa3) return { mime:'video/webm', bytes }
  throw Error('BAD_CONTENT')
}

module.exports = { readJson, origin, fetchModels, fetchBalance, fetchH3, fetchH3Content, validH3, validH3Ids, validH3Submission }
