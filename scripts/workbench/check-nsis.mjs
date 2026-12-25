// Local electron-builder output only. Never launch the installer or follow feed URLs.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createReadStream, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import sevenZip from '7zip-bin'
import yaml from 'js-yaml'

const filename = version => `aittco-${version}-win-x64.exe`

export function checkManifest(manifest, version, size, sha512) {
  assert.equal(manifest.version, version)
  assert.equal(manifest.path, filename(version))
  assert.equal(manifest.sha512, sha512)
  assert.ok(Array.isArray(manifest.files) && manifest.files.length === 1)
  const [file] = manifest.files
  assert.equal(file.url, filename(version))
  assert.equal(file.size, size)
  assert.equal(file.sha512, sha512)
}

async function digest(stream, algorithm = 'sha256', encoding = 'hex') {
  const hash = createHash(algorithm)
  for await (const chunk of stream) hash.update(chunk)
  return hash.digest(encoding)
}

async function verifyPayload(installer, unpacked, file) {
  const source = join(unpacked, file)
  assert.ok(statSync(source).size > 0)
  // 7za reads the embedded 7z payload directly. Stream only the selected file.
  const child = spawn(sevenZip.path7za, ['x', '-so', installer, file], {
    stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true, timeout: 120000,
  })
  const [[code], actual, expected] = await Promise.all([
    once(child, 'close'), digest(child.stdout), digest(createReadStream(source)),
  ])
  assert.equal(code, 0, `Cannot read ${file}`)
  assert.equal(actual, expected, `Payload mismatch for ${file}`)
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const [, , artifacts, unpacked] = process.argv
  assert.ok(artifacts && unpacked, 'Expected NSIS artifacts and win-unpacked directories')
  const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
  const installer = resolve(artifacts, filename(version))
  const manifest = yaml.load(readFileSync(join(artifacts, 'latest.yml'), 'utf8'))
  const size = statSync(installer).size
  checkManifest(manifest, version, size, await digest(createReadStream(installer), 'sha512', 'base64'))
  const files = ['resources/app.asar', '艾特智绘.exe', 'resources/workbench-core/codex.exe', 'resources/workbench-core/NOTICE.txt']
  for (const file of files) await verifyPayload(installer, unpacked, file)
  console.log({ version, size, sha256: await digest(createReadStream(installer)), files })
}
