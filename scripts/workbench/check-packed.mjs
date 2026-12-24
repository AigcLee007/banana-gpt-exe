import { listPackage, extractFile } from '@electron/asar'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const archive = process.argv[2]
if (!archive) throw Error('Expected path to resources/app.asar')
const packed = new Set(listPackage(archive).map(path => path.replaceAll('\\', '/').replace(/^\//, '')))
let count = 0
function verify(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = `${directory}/${entry.name}`
    assert.ok(packed.delete(file), `Missing ${file}`)
    if (entry.isDirectory()) verify(file)
    else {
      assert.ok(entry.isFile() && readFileSync(file).equals(extractFile(archive, join(directory, entry.name))), `Mismatch ${file}`)
      count++
    }
  }
}
for (const dir of ['electron', 'dist']) verify(dir)
assert.equal([...packed].filter(file => /^(electron|dist)\//.test(file)).length, 0, 'Stale package entries')
const manifest = JSON.parse(readFileSync('package.json', 'utf8'))
const bundled = JSON.parse(extractFile(archive, 'package.json').toString())
assert.equal(bundled.version, manifest.version)
assert.equal(bundled.main, manifest.main)
const ajv = JSON.parse(extractFile(archive, join('node_modules', 'ajv', 'package.json')).toString())
assert.equal(ajv.version, manifest.dependencies.ajv)
console.log({ version: bundled.version, filesVerified: count, ajv: ajv.version })
