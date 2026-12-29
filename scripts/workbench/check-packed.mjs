import { verifyMacCore } from './mac-core.mjs'
import { listPackage, extractFile } from '@electron/asar'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import binary from '../../electron/workbench/coreBinary.cjs'
import mode from '../../electron/workbench/desktopMode.cjs'

const [, , archive, target, flavor] = process.argv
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
assert.ok(!flavor || flavor === 'preview')
assert.equal(mode.desktopMode(true, bundled, {}).preview, flavor === 'preview')
if (!flavor) {
  assert.equal(bundled.name, manifest.name)
  assert.equal(bundled.workbenchAgentPreview, undefined)
}
if (target || flavor) {
  const directory = binary.coreDirectory(dirname(resolve(archive)), target)
  const core = await binary.resolveCore(directory, target)
  if (target.startsWith('darwin-')) await verifyMacCore(core, target)
  assert.ok(readFileSync(join(directory, 'NOTICE.txt')).equals(readFileSync('build/codex-notice.txt')), 'Missing or changed Codex notice')
  console.log({ target, core: binary.pin(target).version, preview: flavor === 'preview' })
}
const ajv = JSON.parse(extractFile(archive, join('node_modules', 'ajv', 'package.json')).toString())
assert.equal(ajv.version, manifest.dependencies.ajv)
console.log({ version: bundled.version, filesVerified: count, ajv: ajv.version })
