// Trusted host only. Read a single independently verified billing record.
// Keep receipt IDs and account information out of argv, stdout and errors.
import { pathToFileURL } from 'node:url'
import { isAbsolute } from 'node:path'
import { statSync } from 'node:fs'
import { ledger } from './workbenchBilling.mjs'

export async function settleReceipt(filename, stream) {
  if (!isAbsolute(filename) || !statSync(filename).isFile()) throw Error('missing ledger')
  const chunks = []
  let bytes = 0
  for await (const chunk of stream) {
    bytes += Buffer.byteLength(chunk)
    if (bytes > 4096) throw Error('oversized record')
    chunks.push(Buffer.from(chunk))
  }
  const record = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  const digest = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
  if (
    !digest(record?.principal) ||
    !digest(record.request) ||
    typeof record.receipt !== 'string' ||
    !/^[!-~]{1,256}$/.test(record.receipt) ||
    (record.upstream !== undefined && !digest(record.upstream)) ||
    Object.keys(record).length !== (record.upstream === undefined ? 4 : 5)
  )
    throw Error('invalid record')
  const db = ledger(filename)
  try {
    return db.settle(record.principal, record.request, record.receipt, record.actual, record.upstream)
  } finally {
    db.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log((await settleReceipt(process.env.BILLING_DB, process.stdin)) ? 'settled' : 'unchanged')
  } catch {
    console.error('Settlement refused. Check ledger and verified receipt.')
    process.exitCode = 1
  }
}
