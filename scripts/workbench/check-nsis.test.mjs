import assert from 'node:assert/strict'
import test from 'node:test'
import { checkManifest } from './check-nsis.mjs'

const version = '1.0.0-test.1'
const path = `aittco-${version}-win-x64.exe`
const sha512 = Buffer.alloc(64, 9).toString('base64')
const file = { url: path, size: 42, sha512 }
const manifest = { version, path, sha512, files: [file] }

test('accepts a single matching Windows x64 installer', () => {
  checkManifest(manifest, version, file.size, sha512)
})

for (const [name, patch] of Object.entries({
  version: { version: '1.0.0' },
  path: { path: '../' + path },
  url: { files: [{ ...file, url: 'other.exe' }] },
  multiple: { files: [file, file] },
  size: { files: [{ ...file, size: 43 }] },
  digest: { sha512: 'wrong' },
  fileDigest: { files: [{ ...file, sha512: 'wrong' }] },
})) test(`rejects incorrect installer metadata (${name})`, () => {
  assert.throws(() => checkManifest({ ...manifest, ...patch }, version, file.size, sha512))
})
