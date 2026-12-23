const { Readable } = require('node:stream')

const resultPaths = new Map([
  ['https://visionary.beer', /^\/api\/generations\/[A-Za-z0-9_./~-]+$/],
  ['https://media.visionary.beer', /^\/media\/[A-Za-z0-9_./~-]+$/],
])

async function handleVisionaryResult(request, fetchImpl) {
  if (request.method !== 'GET') return new Response(null, { status: 405 })
  const incoming = new URL(request.url)
  const route = /^\/image-result\/([12])(\/.*)$/.exec(incoming.pathname)
  const origin = route?.[1] === '1' ? 'https://visionary.beer' : 'https://media.visionary.beer'
  if (!route || !resultPaths.get(origin).test(route[2])) return new Response(null, { status: 403 })
  let target = new URL(`${origin}${route[2]}${incoming.search}`)
  try {
    for (let hop = 0; hop <= 2; hop++) {
      const upstream = await fetchImpl(target.href, { redirect: 'manual', credentials: 'omit', signal: request.signal })
      if ([301, 302, 303, 307, 308].includes(upstream.status)) {
        await upstream.body?.cancel()
        const location = upstream.headers.get('Location')
        if (!location) break
        target = new URL(location, target)
        if (target.username || target.password || !resultPaths.get(target.origin)?.test(target.pathname)) return new Response(null, { status: 403 })
        continue
      }
      const mime = upstream.headers.get('Content-Type') ?? ''
      if (!upstream.ok || !/^image\/(?:png|jpe?g|webp|gif|avif)(?:;|$)/i.test(mime)) {
        await upstream.body?.cancel()
        return new Response(null, { status: upstream.ok ? 502 : upstream.status })
      }
      return new Response(upstream.body, { headers: {
        'Content-Type': mime, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "sandbox; default-src 'none'",
      } })
    }
  } catch { /* Do not expose source URLs or the upstream error response. */ }
  return new Response(null, { status: 502 })
}

// Electron net.fetch rejects manual redirects. ClientRequest exposes the
// redirect target before following it, so the allowlist can be checked first.
function createVisionaryElectronFetch(net) {
  return (url, { signal }) => new Promise((resolve, reject) => {
    signal?.throwIfAborted()
    const request = net.request({ url, method: 'GET', redirect: 'manual', credentials: 'omit', useSessionCookies: false })
    const abort = () => {
      request.abort()
      reject(signal.reason)
    }
    const detach = () => signal?.removeEventListener('abort', abort)
    signal?.addEventListener('abort', abort, { once: true })
    request.on('error', error => { detach(); reject(error) })
    request.once('redirect', (status, _method, location) => {
      detach()
      try { resolve(new Response(null, { status, headers: { Location: location } })) }
      catch (error) { reject(error) }
      request.abort()
    })
    request.once('response', response => {
      response.once('end', detach)
      response.once('close', detach)
      response.once('error', detach)
      const status = response.statusCode
      const mime = response.headers['content-type']
      try {
        const body = [204, 205, 304].includes(status) ? null : Readable.toWeb(response)
        if (!body) response.resume()
        resolve(new Response(body, { status, headers: typeof mime === 'string' ? { 'Content-Type': mime } : {} }))
      } catch (error) { request.abort(); detach(); reject(error) }
    })
    request.end()
  })
}

// Only turn recognized provider result URLs into requests for the existing relay.
function readVisionaryResult(value, signal, fetchImpl) {
  const url = new URL(value)
  if (url.username || url.password || !resultPaths.get(url.origin)?.test(url.pathname)) throw Error('BAD_RESULT')
  const source = url.origin === 'https://visionary.beer' ? 1 : 2
  const path = '/image-result/' + source + url.pathname + url.search
  return handleVisionaryResult(new Request('app://local' + path, {signal}), fetchImpl)
}

module.exports = { createVisionaryElectronFetch, handleVisionaryResult, readVisionaryResult }
