import { settleReceipt } from './settleWorkbench.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { billingService, ledger } from './workbenchBilling.mjs'

test('two workers reserve once, replay the same video receipt and fail closed across restart', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'billing-')),
    filename = join(dir, 'claims.sqlite')
  const servers = []
  let calls = 0
  const options = {
    filename,
    upstream: 'https://example.invalid',
    limit: 30,
    imageHold: 10,
    videoHold: 20,
    transport: async (url, { headers }) => {
      calls++
      if (headers['x-workbench-request-id'] === 'lost') throw Error('lost')
      await new Promise((resolve) => setTimeout(resolve, 30))
      return Response.json({ id: 'video-1', status: 'queued' })
    },
  }
  async function start() {
    const server = billingService(options)
    servers.push(server)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    return 'http://127.0.0.1:' + server.address().port
  }
  async function stop() {
    for (const s of servers.splice(0)) {
      s.close()
      await once(s, 'close')
    }
  }
  t.after(async () => {
    await stop()
    rmSync(dir, { recursive: true, force: true })
  })
  const [a, b] = await Promise.all([start(), start()])
  const post = (base, id, body = 'private-prompt', route = 'videos', token = 'test-token') =>
    fetch(base + '/v1/' + route, {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + token,
        'X-Workbench-Request-Id': id,
        'content-type': 'application/json',
      },
      body,
    })
  const pair = await Promise.all([post(a, 'same'), post(b, 'same')])
  assert.equal(calls, 1)
  assert.ok(pair.some((x) => x.ok))
  assert.equal((await post(b, 'same', 'changed')).status, 409)
  assert.equal((await post(a, 'over')).status, 402)
  assert.equal((await post(a, 'lost', 'x', 'images/generations')).status, 503)
  assert.equal((await post(b, '', '', 'images/generations')).status, 400)
  await stop()
  assert.ok(!readFileSync(filename).includes('test-token'))
  assert.ok(!readFileSync(filename).includes('private-prompt'))
  const c = await start()
  assert.equal((await (await post(c, 'same')).json()).id, 'video-1')
  assert.equal((await post(c, 'lost', 'x', 'images/generations')).status, 409)
  assert.equal(calls, 2)
  assert.equal((await post(c, 'same', 'private-prompt', 'videos', 'other-test-key')).status, 200)
  assert.equal(calls, 3)
})
test('a unique trusted receipt releases only the unused hold once', () => {
  const db = ledger(':memory:')
  try {
    assert.equal(db.reserve('p', '1', 'a', 10, 10).state, 'new')
    assert.equal(db.settle('p', '1', 'receipt-a', 4), true)
    assert.equal(db.settle('p', '1', 'receipt-a', 4), false)
    assert.throws(() => db.settle('p', '1', 'receipt-a', 0))
    assert.equal(db.reserve('p', '2', 'b', 6, 10).state, 'new')
    assert.throws(() => db.settle('p', '2', 'receipt-a', 0))
    assert.equal(db.reserve('p', '3', 'c', 1, 10).state, 'limit')
  } finally {
    db.close()
  }
})

test('local settlement survives restart and cannot release another request or reuse a receipt', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'receipts-'))
  const filename = join(dir, 'holds.sqlite')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const principal = 'a'.repeat(64)
  const request = 'b'.repeat(64)
  const db = ledger(filename)
  db.reserve(principal, request, 'x', 10, 10)
  db.close()
  const run = (patch = {}) =>
    settleReceipt(filename, [
      JSON.stringify({
        principal,
        request,
        receipt: 'verified-1',
        actual: 0,
        ...patch,
      }),
    ])
  await assert.rejects(run({ request: 'c'.repeat(64) }))
  await assert.rejects(run({ actual: -1 }))
  await assert.rejects(run({ receipt: 'x'.repeat(5000) }))
  assert.equal(await run(), true)
  assert.equal(await run(), false)
  await assert.rejects(run({ actual: 1 }))
  const fresh = ledger(filename)
  try {
    assert.equal(fresh.reserve(principal, request, 'x', 10, 10).state, 'duplicate')
    assert.equal(fresh.reserve(principal, 'new', 'y', 10, 10).state, 'new')
  } finally {
    fresh.close()
  }
})

test('Responses streams reserve once, survive restart and require a matching upstream billing reference', async t => {
  const { createHash } = await import('node:crypto')
  const hash = s => createHash('sha256').update(s).digest('hex')
  const dir = mkdtempSync(join(tmpdir(), 'response-billing-'))
  const filename = join(dir, 'holds.sqlite')
  const auth = 'Bearer test-payment-only'
  const servers = []
  let calls = 0
  async function start(textHold) {
    const service = billingService({ filename, upstream: 'https://example.invalid', limit: 24,
      imageHold: 3, videoHold: 6, textHold, transport: async (url, { headers }) => {
        assert.equal(url.pathname, '/v1/responses')
        calls++
        if (headers['x-workbench-request-id'] === 'lost') throw Error('lost')
        return new Response('data: hello\n\n', { headers: { 'content-type': 'text/event-stream',
          'x-request-id': 'verified-upstream-001', 'set-cookie': 'private' } })
      } })
    servers.push(service)
    service.listen(0, '127.0.0.1')
    await once(service, 'listening')
    return 'http://127.0.0.1:' + service.address().port + '/v1/responses'
  }
  async function stop() {
    for (const service of servers.splice(0)) await new Promise(resolve => service.close(resolve))
  }
  t.after(async () => { await stop(); rmSync(dir, { recursive: true, force: true }) })
  const post = (url, id, body = '{"input":"private-text"}') => fetch(url, { method: 'POST', body,
    headers: { authorization: auth, 'content-type': 'application/json', 'x-workbench-request-id': id } })
  assert.equal((await post(await start(), 'same')).status, 404)
  const a = await start(12), b = await start(12)
  const pair = await Promise.all([post(a, 'same'), post(b, 'same')])
  assert.deepEqual(pair.map(r => r.status).sort(), [200, 409])
  const ok = pair.find(r => r.ok)
  assert.equal(ok.headers.get('x-request-id'), 'verified-upstream-001')
  assert.equal(ok.headers.get('set-cookie'), null)
  assert.equal(await ok.text(), 'data: hello\n\n')
  assert.equal((await post(a, 'same', '{}')).status, 409)
  assert.equal((await post(a, 'lost')).status, 503)
  await stop()
  for (const value of ['private-text', auth, 'verified-upstream-001']) assert.ok(!readFileSync(filename).includes(value))
  const c = await start(12)
  assert.equal((await post(c, 'lost')).status, 409)
  assert.equal((await post(c, 'same')).status, 409)
  assert.equal((await post(c, 'over')).status, 402)
  assert.equal(calls, 2)
  const principal = hash(auth), request = hash('same'), upstream = hash('verified-upstream-001')
  const settle = patch => settleReceipt(filename, [JSON.stringify({ principal, request, receipt: 'receipt-ok', actual: 4, ...patch })])
  await assert.rejects(settle({}))
  await assert.rejects(settle({ upstream: hash('other') }))
  await assert.rejects(settle({ request: hash('lost'), upstream }))
  assert.equal(await settle({ upstream }), true)
  assert.equal(await settle({ upstream }), false)
  await assert.rejects(settle({ upstream, actual: 0 }))
  const db = ledger(filename)
  try {
    const row = db.audit(principal, request)
    assert.equal(row.actual, 4)
    assert.equal(row.held, 12)
    assert.equal(row.upstream, upstream)
    assert.equal(db.audit(principal, hash('lost')).actual, null)
    assert.equal(db.audit(hash('other'), request), null)
  } finally { db.close() }
})
