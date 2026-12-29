import { verifyMacCore } from './mac-core.mjs'
import { createHash } from 'node:crypto'
import { readFile, mkdir, mkdtemp, chmod, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { extract } from 'tar'
import binary from '../../electron/workbench/coreBinary.cjs'

const [, , target = binary.target, localArchive] = process.argv
const pin = binary.pin(target)
const directory = binary.coreDirectory(null, target)
if (!localArchive && await binary.resolveCore(directory, target).catch(() => false)) {
  if (target.startsWith('darwin-')) await verifyMacCore(join(directory, pin.name), target)
  console.log(`Codex ${pin.version} ${target} already verified`)
} else {
  const archive = localArchive ? await readFile(localArchive) : await (async () => {
    const response = await fetch(pin.archive, { redirect: 'error', signal: AbortSignal.timeout(300000) })
    if (!response.ok) throw Error(`Registry status ${response.status}`)
    return Buffer.from(await response.arrayBuffer())
  })()
  if (createHash('sha512').update(archive).digest('base64') !== pin.sha512) throw Error('Unexpected Codex package')
  await mkdir(directory, { recursive: true })
  const tmp = await mkdtemp(join(directory, '.stage-'))
  try {
    await new Promise((resolve, reject) => {
      const unpack = extract({
        cwd: tmp, strip: pin.path.split('/').length - 1, strict: true,
        filter: (path, entry) => path === pin.path && entry.type === 'File',
      })
      unpack.once('error', reject).once('close', resolve).end(archive)
    })
    await chmod(join(tmp, pin.name), 0o755)
    const executable = await binary.resolveCore(tmp, target)
    if (target.startsWith('darwin-')) await verifyMacCore(executable, target)
    await rename(executable, join(directory, pin.name))
    console.log(`Verified Codex ${pin.version} ${target} (${pin.sha256})`)
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
}
