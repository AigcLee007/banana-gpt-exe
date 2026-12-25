const { createHash } = require('node:crypto')
const { readFileSync, lstatSync } = require('node:fs')
const { join } = require('node:path')
const { pin, coreDirectory } = require('../electron/workbench/coreBinary.cjs')

function forTarget(target, directory) {
  if (!target) return undefined
  const { name, sha256 } = pin(target)
  const from = directory || coreDirectory(null, target)
  const path = join(from, name)
  try {
    if (!lstatSync(path).isFile() || createHash('sha256').update(readFileSync(path)).digest('hex') !== sha256)
      throw Error()
  } catch { throw Error('CODEX_UNAVAILABLE') }
  return [
    { from, to: 'workbench-core', filter: [name] },
    { from: join(__dirname, 'codex-notice.txt'), to: 'workbench-core/NOTICE.txt' },
  ]
}
module.exports = { forTarget }
