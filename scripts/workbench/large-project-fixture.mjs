// Offline fixture. No gateway, credentials or network needed. Never overwrite an existing checkout.
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { deepStrictEqual } from 'node:assert'
const [mode, directory] = process.argv.slice(2)
if (!directory || !['create', 'verify'].includes(mode)) throw Error('Use create|verify <directory>')
const root = resolve(directory)
const write = (name, value) => writeFileSync(join(root, name), value, { flag: 'wx' })
const order = i => ({
  id: i, shop: 'store' + (i % 37), sku: 'sku' + (i % 211), price: 100 + (i * 97 % 8881),
  qty: i % 7 + 1, discount: (i * 17) % 100, refunded: i % 9 === 0 ? 1 : 0,
  taxBps: [0, 600, 900, 1300][i % 4], cancelled: i % 11 === 0,
})
if (mode === 'create') {
  mkdirSync(dirname(root), { recursive: true })
  mkdirSync(root)
  mkdirSync(join(root, 'orders'))
  mkdirSync(join(root, 'packages'))
  write('package.json', JSON.stringify({ name: 'regional-sales', private: true, workspaces: ['packages/*'],
    scripts: { test: 'node --test tests', build: 'node build.js', report: 'node dist/index.js' } }, null, 2))
  for (let batch = 0; batch < 1024; batch++) {
    const data = Array.from({ length: 100 }, (_, j) => order(batch * 100 + j))
    // Overlap the previous page like a retried import.
    if (batch) data.unshift(order(batch * 100 - 1))
    write('orders/' + batch + '.json', JSON.stringify(data))
  }
  const modules = {
    source: "dir => require('fs').readdirSync(dir).flatMap(f => JSON.parse(require('fs').readFileSync(dir + '/' + f)))",
    unique: 'rows => rows',
    active: 'o => true',
    quantity: 'o => o.qty',
    net: '(o, qty) => o.price * qty - o.discount',
    tax: '(net, bps) => Math.floor(net * bps / 10000)',
    group: 'rows => rows.length',
    report: "rows => require('../group')(require('../unique')(rows).filter(require('../active')))",
  }
  for (const [name, code] of Object.entries(modules)) {
    mkdirSync(join(root, 'packages', name))
    write('packages/' + name + '/package.json', JSON.stringify({ name: '@sales/' + name, version: '1.0.0' }))
    write('packages/' + name + '/index.js', 'module.exports = ' + code + '\n')
  }
  write('index.js', "console.log(JSON.stringify(require('./packages/report')(require('./packages/source')('orders'))))\n")
  write('build.js', "require('fs').mkdirSync('dist',{recursive:true});require('fs').copyFileSync('index.js','dist/index.js')\n")
  write('SPEC.md', `Repair this CommonJS npm workspace using all eight packages. Use built-in Node.js only.
Each JSON page is an array. Deduplicate by numeric id (first wins), exclude cancelled orders.
Units are qty minus refunded. Keep zero-unit non-cancelled orders. Net cents are units times (price minus per-unit discount).
Round tax half up on each line in integer cents at taxBps / 10000. No floating point drift.
CLI node dist/index.js from root prints only a JSON array sorted lexically by shop. Each row must have exactly
{shop,orders,units,net,tax,gross}, gross=net+tax. Also write identical JSON to result.json in root.
Use the data at runtime. npm test must exercise all packages, edge cases, import replay and built CLI.
npm run build must refresh dist without mutating orders. npm run report must work after building.
Add a README with usage and results. For the initial baseline run node baseline.js once, never twice.`)
  write('baseline.js', "require('fs').appendFileSync('runs.txt','baseline\\n');require('./index.js')\n")
  console.log('Created 8 packages, 1024 pages, 103423 records')
} else {
  const expected = new Map()
  for (let i = 0; i < 102400; i++) {
    const x = order(i)
    if (x.cancelled) continue
    const row = expected.get(x.shop) || { shop: x.shop, orders: 0, units: 0, net: 0, tax: 0, gross: 0 }
    const q = x.qty - x.refunded
    const amount = q * (x.price - x.discount)
    row.units += q
    row.orders++
    row.net += amount
    row.tax += Number((BigInt(amount * x.taxBps) + 5000n) / 10000n)
    row.gross = row.net + row.tax
    expected.set(x.shop, row)
  }
  const rows = [...expected.values()].sort((a, b) => a.shop < b.shop ? -1 : 1)
  deepStrictEqual(JSON.parse(readFileSync(join(root, 'result.json'))), rows)
  deepStrictEqual(readFileSync(join(root, 'runs.txt'), 'utf8'), 'baseline\n')
  console.log({ shops: rows.length, gross: rows.reduce((n, r) => n + r.gross, 0), baselineRuns: 1 })
}
