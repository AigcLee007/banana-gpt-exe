const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { randomUUID, createHash } = require('node:crypto')

const protectedNames = /^(?:\.env(?:\..*)?|\.ssh|\.aws|\.config|\.azure|\.kube|\.gnupg|\.git|\.npmrc|\.netrc|\.git-credentials|\.codex|\.claude|\.docker|appdata|id_rsa|id_ed25519|credentials(?:\.json)?|.*\.(?:key|pem|pfx|p12))$/i
const device = /^(?:con|nul|aux|prn|com[1-9]|lpt[1-9])(?:\.|$)/i

function validPart(name) {
  return name && !/[<>:"/\\|?*\x00-\x1f]|[. ]$/.test(name) &&
    !device.test(name) && !protectedNames.test(name)
}

function contains(parent, child) {
  const rel = path.relative(parent.toLowerCase(), child.toLowerCase())
  return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)
}

function protectedRoot(root, userData) {
  const home = os.homedir()
  const system = process.platform === 'win32'
    ? [process.env.SystemRoot, process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramData]
    : ['/System', '/Library', '/Applications', '/usr', '/bin', '/etc', '/private/etc', '/var', '/private/var', '/dev', '/proc', '/sys']
  const privateDirs = [userData, path.join(home, 'Library'), ...system].filter(Boolean)
  return contains(root, home) || privateDirs.some(dir => contains(dir, root) || contains(root, dir))
}

// Metadata preflight only. Do not turn a successful check into a path-based open.
function identity(file, directory) {
  const info = fs.lstatSync(file, { bigint: true })
  if (info.isSymbolicLink() || !info.ino || fs.realpathSync.native(file) !== file) return null
  if (directory) return info.isDirectory() ? [info.dev, info.ino, info.birthtimeNs].join(':') : null
  if (!info.isFile() || info.nlink !== 1n) return null
  return [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':')
}

function directoryChain(root) {
  const disk = path.parse(root).root
  if (!disk || root === disk || root.startsWith('\\\\') || path.resolve(root) !== root) return null
  let current = disk
  const ids = []
  for (const part of root.slice(disk.length).split(path.sep)) {
    if (!validPart(part)) return null
    current = path.join(current, part)
    const id = identity(current, true)
    if (!id) return null
    ids.push(id)
  }
  return ids.join('/')
}

async function chooseProject(dialog, userData, isCurrent = () => true) {
  if (!userData || !path.isAbsolute(userData)) return null
  const { canceled, filePaths } = await dialog.showOpenDialog({ properties: ['openDirectory'] })
  if (!isCurrent() || canceled !== false || !Array.isArray(filePaths) || filePaths.length !== 1) return null
  return openDirectory(filePaths[0], userData)
}

function openDirectory(root, userData, expected) {
  try {
    if (!userData || !path.isAbsolute(userData) || !path.isAbsolute(root)) return null
    if (protectedRoot(root, fs.realpathSync.native(userData))) return null
    const original = directoryChain(root)
    if (!original || (expected !== undefined && original !== expected)) return null
    const projectId = randomUUID()
    let revoked = false

    // Local display only. Never return paths, follow links, recurse or open files.
    async function preview() {
      try {
        if (revoked || directoryChain(root) !== original) throw Error()
        const before = fs.lstatSync(root, { bigint: true })
        const entries = []
        const versions = []
        let scanned = 0, limit
        const dir = await fs.promises.opendir(root, { bufferSize: 16 })
        try {
          while (!revoked) {
            const item = await dir.read()
            if (!item || revoked) break
            if (++scanned > 200) { limit = 'scan'; break }
            const name = item.name
            if (!validPart(name) || /^[.$ ]|[\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufffd]/u.test(name) ||
                /^(?:node_modules|desktop\.ini|thumbs\.db)$/i.test(name) || item.isSymbolicLink()) continue
            const folder = item.isDirectory()
            if (!folder && !item.isFile()) continue
            if (directoryChain(root) !== original) throw Error()
            const version = identity(path.join(root, name), folder)
            if (!version) continue
            if (entries.length === 50) { limit = 'display'; break }
            versions.push(version)
            entries.push({ name, kind: folder ? 'folder' : 'file' })
          }
        } finally {
          await dir.close()
        }
        // A directory timestamp alone cannot detect changes to a listed file
        // or a new hard link in another directory. Keep identities main-only.
        if (revoked || directoryChain(root) !== original) throw Error()
        if (entries.some(({ name, kind }, i) =>
          identity(path.join(root, name), kind === 'folder') !== versions[i])) throw Error()
        if (directoryChain(root) !== original ||
            fs.lstatSync(root, { bigint: true }).ctimeNs !== before.ctimeNs) throw Error()
        entries.sort((a, b) => a.kind === b.kind ? a.name.localeCompare(b.name, 'zh-CN') : a.kind === 'folder' ? -1 : 1)
        return limit ? { entries, truncated: true, limit } : { entries, truncated: false }
      } catch {
        revoked = true
        throw Error('PROJECT_UNAVAILABLE')
      }
    }

    function inspect(relative) {
      if (revoked || typeof relative !== 'string') return null
      const parts = relative.split(/[\\/]/)
      if (!parts.every(validPart)) return null
      try {
        if (directoryChain(root) !== original) {
          revoked = true
          return null
        }
      } catch {
        revoked = true
        return null
      }
      try {
        let current = root
        const hash = createHash('sha256').update(projectId).update(relative)
        for (const [index, part] of parts.entries()) {
          current = path.join(current, part)
          const id = identity(current, index < parts.length - 1)
          if (!id) return null
          hash.update('\0' + id)
        }
        return hash.digest('hex')
      } catch {
        return null
      }
    }

    return {
      projectId, inspect, preview, label: path.basename(root),
      // Main-process capability only. Never serialize the selected absolute path.
      directory() {
        try {
          if (!revoked && directoryChain(root) === original) return { root, original }
        } catch { /* root was removed or replaced */ }
        revoked = true
        throw Error('PROJECT_UNAVAILABLE')
      },
      matches: (relative, version) => typeof version === 'string' && inspect(relative) === version,
      revoke: () => { revoked = true },
    }
  } catch {
    return null
  }
}

// One selector per run and account. A dismissed dialog keeps the current grant.
function createProjectSelection({ dialog, userData, runSignal, accountSignal }) {
  const signals = [runSignal, accountSignal]
  if (signals.some(signal => !signal || signal.aborted)) throw new Error('WORKBENCH_DENIED')
  let active = null
  let generation = 0
  let closed = false

  function clear() {
    const previous = active
    active = null
    previous?.project.revoke()
    previous?.controller.abort()
  }

  function close() {
    closed = true
    for (const signal of signals) signal.removeEventListener('abort', close)
    clear()
  }

  for (const signal of signals) signal.addEventListener('abort', close)

  async function choose() {
    if (closed) return null
    const ticket = ++generation
    const project = await chooseProject(dialog, userData, () => !closed && ticket === generation)
    return activate(project, ticket)
  }
  function restore({ root, original }) {
    if (closed || !original || typeof original !== 'string') return null
    return activate(openDirectory(root, userData, original), ++generation)
  }
  function activate(project, ticket) {
    const isCurrent = () => !closed && ticket === generation
    if (!project) return null
    if (isCurrent()) clear()
    // Revoking the previous scope can synchronously stop the run.
    if (!isCurrent()) {
      project.revoke()
      return null
    }
    active = { project, controller: new AbortController() }
    return { project, projectSignal: active.controller.signal }
  }

  async function preview() {
    const grant = active
    if (!grant || closed) throw Error('PROJECT_UNAVAILABLE')
    const result = await grant.project.preview()
    if (active !== grant) throw Error('STALE_PROFILE')
    return result
  }
  function current() {
    if (closed || !active || active.controller.signal.aborted) throw Error('PROJECT_UNAVAILABLE')
    return { project: active.project, projectSignal: active.controller.signal }
  }
  return { choose, restore, close, preview, current }
}

module.exports = { chooseProject, createProjectSelection, validPart }
