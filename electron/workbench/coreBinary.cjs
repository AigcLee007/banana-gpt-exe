const { createHash } = require('node:crypto')
const { createReadStream, promises: fs } = require('node:fs')
const { isAbsolute, join, resolve } = require('node:path')

const version = '0.180.0-alpha.5.1'
const targets = {
  'win32-x64': [
    'x86_64-pc-windows-msvc', 'codex.exe',
    '0b53216fc02efdb798c4fb386ed67521fac391196b29a6e8d2eaef70151de486',
    'IJFFZv7VnF4KYQaNDYqJ5HzZkuXqbXCSwVUqqQF5Ii/B5S3aLGKGFBHYkl1mq19uaxD/K0/8TZCX0goQZscnlA==',
  ],
  'darwin-arm64': [
    'aarch64-apple-darwin', 'codex',
    '6101acfa1c3c67baa1e6134fd4012f9aae121691855aaf9261ed6625e878cbf0',
    'plZt+qJuqfEFwRqIA8IWnDSquNH+1tmfUnm3tLiOHHaIHcazUbHqzocBRh3AWtifksmD9p8JyYT/TKUGFsbgHw==',
  ],
  'darwin-x64': [
    'x86_64-apple-darwin', 'codex',
    '38806b6ba08a2018fa6dd50c715b2db0c9d5a921db9b310269cb2eec0943734f',
    '/xp+M/CCsvs2nxnh3Aq38YwwbYz1A/n4JfiRREXS6p87bM10rgEWhBRxIsE0aRJ3t42snbguQ3G6fCh2w4S2aQ==',
  ],
}

function pin(target) {
  if (typeof target !== 'string' || !Object.hasOwn(targets, target)) throw Error('CODEX_UNAVAILABLE')
  const [triple, name, sha256, sha512] = targets[target]
  return {
    version, name, sha256, sha512, path: `package/vendor/${triple}/bin/${name}`,
    archive: `https://registry.npmjs.org/@openai/codex/-/codex-${version}-${target}.tgz`,
  }
}

const target = `${process.platform}-${process.arch}`
function coreDirectory(resourcesPath, platform = target) {
  pin(platform)
  return resourcesPath ? join(resourcesPath, 'workbench-core') :
    resolve(__dirname, '../../output/workbench/binaries', platform)
}

// Recheck the actual bytes before each launch. Never consult PATH or the user's CLI installation.
async function resolveCore(directory, platform = target) {
  try {
    const { name, sha256 } = pin(platform)
    const path = join(directory, name)
    if (!isAbsolute(path) || !(await fs.lstat(path)).isFile()) throw Error()
    await fs.access(path, fs.constants.X_OK)
    const hash = createHash('sha256')
    for await (const data of createReadStream(path)) hash.update(data)
    if (hash.digest('hex') !== sha256) throw Error()
    return path
  } catch { throw Error('CODEX_UNAVAILABLE') }
}

// A menu can reuse an earlier result for the same file. Never return a path
// here: launching the child always goes through resolveCore again.
function createAvailability(verify = resolveCore) {
  let verified, pending
  async function identity(directory, platform) {
    const path = join(directory, pin(platform).name)
    if (!isAbsolute(path)) throw Error()
    const stat = await fs.lstat(path, { bigint: true })
    if (!stat.isFile()) throw Error()
    await fs.access(path, fs.constants.X_OK)
    return [path, platform, stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join('\0')
  }
  return async (directory, platform = target) => {
    try {
      const id = await identity(directory, platform)
      if (id === verified) return true
      verified = undefined
      if (pending?.id === id) return pending.result
      const entry = { id }
      pending = entry
      entry.result = (async () => {
        try {
          await verify(directory, platform)
          if (id !== await identity(directory, platform) || pending !== entry) return false
          verified = id
          return true
        } catch { return false }
        finally { if (pending === entry) pending = undefined }
      })()
      return entry.result
    } catch {
      verified = pending = undefined
      return false
    }
  }
}
module.exports = { target, pin, coreDirectory, resolveCore, createAvailability }
