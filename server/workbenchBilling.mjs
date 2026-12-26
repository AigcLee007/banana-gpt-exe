import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { pathToFileURL } from 'node:url'

const hash = (value) => createHash('sha256').update(value).digest('hex')
const positive = (value) => Number.isSafeInteger(value) && value > 0 && value <= 1e12
const routes = new Set(['/v1/images/generations', '/v1/images/edits', '/v1/videos'])

// A durable reservation precedes any upstream I/O. Lost responses, crashes and
// timeouts never clear the claim. Only a trusted billing receipt can settle it.
export function ledger(filename) {
  const db = new DatabaseSync(filename)
  db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
 CREATE TABLE IF NOT EXISTS claims (
   principal TEXT NOT NULL, request TEXT NOT NULL, fingerprint TEXT NOT NULL,
   day TEXT NOT NULL, held INTEGER NOT NULL, actual INTEGER, receipt TEXT UNIQUE,
   phase TEXT NOT NULL, remote TEXT, PRIMARY KEY(principal,request));
 CREATE INDEX IF NOT EXISTS claims_day ON claims(principal,day);`)
  const find = db.prepare('SELECT * FROM claims WHERE principal=? AND request=?')
  function atomic(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  return {
    close: () => db.close(),
    reserve(principal, request, fingerprint, cost, limit) {
      if (!positive(cost) || !positive(limit)) throw Error('invalid tariff')
      return atomic(() => {
        const row = find.get(principal, request)
        if (row)
          return row.fingerprint !== fingerprint
            ? { state: 'conflict' }
            : { state: 'duplicate', remote: row.remote }
        const day = new Date().toISOString().slice(0, 10)
        const { used } = db
          .prepare(
            'SELECT coalesce(sum(coalesce(actual,held)),0) AS used FROM claims WHERE principal=? AND day=?',
          )
          .get(principal, day)
        if (used > limit - cost) return { state: 'limit' }
        db.prepare(
          "INSERT INTO claims(principal,request,fingerprint,day,held,phase) VALUES(?,?,?,?,?,'pending')",
        ).run(principal, request, fingerprint, day, cost)
        return { state: 'new' }
      })
    },
    finish(principal, request, remote = null) {
      db.prepare("UPDATE claims SET phase='answered', remote=? WHERE principal=? AND request=?").run(
        remote,
        principal,
        request,
      )
    },
    settle(principal, request, receipt, actual) {
      if (typeof receipt !== 'string' || !receipt.trim() || !(actual === 0 || positive(actual)))
        throw Error('invalid receipt')
      return atomic(() => {
        const row = find.get(principal, request)
        if (!row) throw Error('no claim')
        if (row.receipt) {
          if (row.receipt !== hash(receipt) || row.actual !== actual) throw Error('receipt mismatch')
          return false
        }
        db.prepare('UPDATE claims SET receipt=?,actual=? WHERE principal=? AND request=?').run(
          hash(receipt),
          actual,
          principal,
          request,
        )
        return true
      })
    },
  }
}

export function billingService({ filename, upstream, limit, imageHold, videoHold, transport = fetch }) {
  const base = new URL(upstream)
  if (base.protocol !== 'https:' && !(base.protocol === 'http:' && base.hostname === '127.0.0.1'))
    throw Error('invalid upstream')
  if (![limit, imageHold, videoHold].every(positive)) throw Error('invalid quota units')
  const store = ledger(filename)
  const server = createServer(async (req, res) => {
    const send = (code, body) => {
      res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      res.end(JSON.stringify(body))
    }
    try {
      if (req.method === 'GET' && req.url === '/ready') return send(200, { ready: true })
      const path = req.url
      if (req.method !== 'POST' || !routes.has(path)) return send(404, { error: 'route' })
      const auth = req.headers.authorization,
        key = req.headers['x-workbench-request-id'],
        type = req.headers['content-type']
      if (!/^Bearer [!-~]{8,512}$/.test(auth || '')) return send(401, { error: 'account' })
      if (
        !/^[A-Za-z0-9_-]{1,256}$/.test(key || '') ||
        !/^application\/json(?:;|$)|^multipart\/form-data;\s*boundary=/i.test(type || '')
      )
        return send(400, { error: 'request' })
      let size = 0
      const chunks = []
      for await (const chunk of req) {
        if ((size += chunk.length) > 128 * 1024 * 1024) return send(413, { error: 'size' })
        chunks.push(chunk)
      }
      const body = Buffer.concat(chunks)
      const principal = hash(auth),
        request = hash(key)
      const fingerprint = hash(JSON.stringify([path, type, hash(body)]))
      const video = path === '/v1/videos'
      const claim = store.reserve(principal, request, fingerprint, video ? videoHold : imageHold, limit)
      if (claim.state === 'limit') return send(402, { error: 'daily_limit' })
      if (claim.state === 'conflict') return send(409, { error: 'request_changed' })
      if (claim.state === 'duplicate') {
        if (claim.remote) return send(200, { id: claim.remote, status: 'queued' })
        return send(409, { error: 'check_receipt' })
      }
      const upstreamResponse = await transport(new URL(path, base), {
        method: 'POST',
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(600000),
        headers: { authorization: auth, 'content-type': type, 'x-workbench-request-id': key },
      })
      if (!upstreamResponse.ok) {
        await upstreamResponse.body?.cancel()
        return send(502, { error: 'check_receipt' })
      }
      if (video) {
        const result = await upstreamResponse.json()
        const id = result?.id ?? result?.task_id ?? result?.data?.id ?? result?.data?.task_id
        if (typeof id !== 'string' || !/^[\w-]{1,256}$/.test(id)) return send(502, { error: 'check_receipt' })
        store.finish(principal, request, id)
        return send(200, result)
      }
      res.writeHead(200, {
        'content-type': upstreamResponse.headers.get('content-type') || 'application/json',
        'cache-control': 'no-store',
      })
      await pipeline(Readable.fromWeb(upstreamResponse.body), res)
      store.finish(principal, request)
    } catch {
      if (!res.headersSent) send(503, { error: 'check_receipt' })
      else res.destroy()
    }
  })
  server.on('close', () => store.close())
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env
  if (!env.BILLING_DB) throw Error('persistent BILLING_DB required')
  billingService({
    filename: env.BILLING_DB,
    upstream: env.BILLING_UPSTREAM,
    limit: Number(env.BILLING_DAILY_LIMIT),
    imageHold: Number(env.BILLING_IMAGE_HOLD),
    videoHold: Number(env.BILLING_VIDEO_HOLD),
  }).listen(5191, '127.0.0.1')
}
