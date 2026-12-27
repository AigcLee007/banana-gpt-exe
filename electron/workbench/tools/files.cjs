const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { execFile } = require('node:child_process')
const exec = require('node:util').promisify(execFile)
const { validPart } = require('../projects.cjs')

const limit = 512 * 1024
const digest = value => createHash('sha256').update(value).digest('hex')
const native = process.platform === 'win32' && process.arch === 'x64'
const compiler = native && path.join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
const ignored = /^(?:node_modules|dist|coverage|target|__pycache__|desktop\.ini|thumbs\.db|dev-proxy\.config\.json|(?:service[-_]account|secrets?|tokens?|passwords?|private[-_]key)(?:\..*)?|.*\.(?:jks|keystore|kdbx|ppk|sqlite3?|db|log))$/i
const hidden = /^(?:\.|\$| )|[\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufffd]|~\d/i
const sensitive = /-----BEGIN [\w ]*PRIVATE KEY-----|\b(?:sk-[\w-]{8,}|bearer\s+\S+|(?:api[_-]?key|secret|password|access[_-]?token)["']?\s*[:=]\s*["'`][^"'`\s]{4,})/i
const safeName = name => validPart(name) && !ignored.test(name) && !hidden.test(name) && name.isWellFormed()
function safePath(relative) {
  return typeof relative === 'string' && relative.length <= 240 && relative.split('/').every(safeName)
}
// Only literal, positive paths from the root ignore file. Never evaluate
// repository-supplied globs or let negation override the built-in exclusions.
function projectExclusions(text) {
  const roots = new Set(), names = new Set()
  const fold = value => process.platform === 'win32' ? value.toLowerCase() : value
  for (const line of text.split(/\r?\n/)) {
    if (!line || /^[!#]/.test(line) || /[*?\\[\]]/.test(line)) continue
    const rule = line.trimEnd()
    const entry = rule.replace(/\/$/, '')
    const name = entry.replace(/^\//, '')
    if (safePath(name)) (entry.includes('/') ? roots : names).add(fold(name) + (rule.endsWith('/') ? '/' : ''))
  }
  return (relative, directory) => {
    const parts = fold(relative).split('/')
    let prefix = ''
    return parts.some((name, index) => {
      prefix = prefix ? prefix + '/' + name : name
      return roots.has(prefix) || names.has(name) ||
        ((directory || index < parts.length - 1) && (roots.has(prefix + '/') || names.has(name + '/')))
    })
  }
}
const entryRank = item => {
  const name = path.posix.basename(item.path)
  if (/^(?:readme(?:\..*)?|package\.json|pyproject\.toml|cargo\.toml|go\.mod|pom\.xml|composer\.json|pubspec\.yaml)$/i.test(name)) return 0
  if (item.kind === 'folder') return /^(?:src|app|lib|electron|server|packages|apps|tests?)$/i.test(name) ? 1 : 2
  return 3
}
function deny(code = 'CODE_FILE_UNAVAILABLE') { throw Error(code) }
function decode(bytes) {
  const bom = bytes.subarray(0, 3).equals(Buffer.from([239, 187, 191]))
  let text
  try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(bom ? 3 : 0)) }
  catch { deny() }
  if (/[\x00-\x08\x0b\x0e-\x1f]/u.test(text) || sensitive.test(text)) deny()
  return { text, bom }
}
const originalText = ({ text, bom }) => bom ? '\ufeff' + text : text

const identity = info => [info.dev, info.ino, info.birthtimeNs].join(':')
const stamp = info => [identity(info), info.size, info.ctimeNs, info.mtimeNs, info.nlink].join(':')
const splitsPair = (text, n) => n > 0 && /[\uD800-\uDBFF]/.test(text[n - 1])
function pageEnd(text, offset) {
  const end = Math.min(text.length, offset + 8000)
  return splitsPair(text, end) ? end - 1 : end
}
function matchPages(text, position, length) {
  const offsets = [0]
  for (let end = pageEnd(text, 0); end < position + length; end = pageEnd(text, offsets.at(-1))) {
    // Shorten the preceding page if a literal would straddle a boundary.
    offsets.push(Math.min(end, position))
  }
  return offsets
}
function inspect(file, dir) {
  const stat = fs.lstatSync(file, { bigint: true })
  if (!stat.ino || stat.isSymbolicLink() || (dir ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1n) ||
      fs.realpathSync.native(file) !== file) deny()
  return stat
}

async function mutate(bytes, prepare) {
  if (!native || !fs.existsSync(compiler)) deny('CODE_WRITE_DISABLED')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aittco-write-'))
  const exe = path.join(dir, 'Writer.exe')
  const source = path.join(dir, 'WindowsFiles.cs')
  const { SystemRoot, windir, TEMP, TMP } = process.env
  const options = { cwd: dir, windowsHide: true, timeout: 10000, maxBuffer: 16384,
    encoding: 'utf8', env: { SystemRoot, windir, TEMP, TMP } }
  try {
    try {
      fs.writeFileSync(source, fs.readFileSync(path.join(__dirname, 'WindowsFiles.cs')), { flag: 'wx' })
      await exec(compiler, ['/nologo', '/noconfig', '/platform:x64', '/out:Writer.exe', 'WindowsFiles.cs'], options)
    } catch { deny('CODE_WRITE_DISABLED') }
    // Re-read and re-authorize on the main thread after the compiler yields.
    // Do not yield again until the checked request has been handed off.
    const expected = prepare()
    const site = Array.isArray(bytes)
    const input = site ? [Buffer.from(expected.file).toString('base64'), expected.parents, 'site',''].join('\n')
      : [Buffer.from(expected.file).toString('base64'), expected.parents, expected.id,
      expected.raw ? createHash('sha256').update(expected.raw).digest('base64') : '',
      bytes === null ? 'remove' : bytes.toString('base64'), ''].join('\n')
    return await new Promise((resolve, reject) => {
      const child = execFile(exe, [], site ? {...options,timeout:90000} : options, (error, stdout) => {
        if (!error) return resolve(stdout.trim())
        if (error.code === 6) return reject(Error('CODE_WRITE_DISABLED'))
        if ([2, 3, 4, 5].includes(error.code)) return reject(Error('CODE_WRITE_CONFLICT'))
        reject(Error('CODE_WRITE_UNKNOWN'))
      })
      // An early native refusal can close the pipe before a large write ends.
      child.stdin.on('error', () => {})
      if (!site) child.stdin.end(input)
      else {
        function* chunks() {
          yield input
          for (const { name, data } of bytes) {
            yield name+'\n'+data.length+'\n'
            for(let i=0;i<data.length;i+=49152) yield data.subarray(i,i+49152).toString('base64')+'\n'
          }
        }
        require('node:stream').pipeline(require('node:stream').Readable.from(chunks()),child.stdin,()=>{})
      }
    })
  } finally {
    for (const file of [exe, source]) { try { fs.unlinkSync(file) } catch {} }
    try { fs.rmdirSync(dir) } catch {}
  }
}

function projectFiles(project, key) {
  const { root, original } = project.directory()
  const rootId = digest(JSON.stringify([root, original]))
  const verify = () => {
    if (project.directory().original !== original) deny()
  }
  // This one fixed metadata path stays main-only, with the same identity,
  // link and size checks as a regular read. Hidden files remain inaccessible.
  let excludes = () => false
  try {
    const rules = readChecked(() => {
      verify()
      return { file: path.join(root, '.gitignore'), parents: original }
    })
    excludes = projectExclusions(rules.text)
  } catch { verify() }
  function locate(relative, folder = false) {
    verify()
    if (!safePath(relative) || excludes(relative, folder) || sensitive.test(relative) || (key && relative.includes(key))) deny()
    const parts = relative.split('/')
    let dir = root, parents = original
    for (const part of folder ? parts : parts.slice(0, -1)) {
      dir = path.join(dir, part)
      parents += '/' + identity(inspect(dir, true))
    }
    return { file: folder ? dir : path.join(dir, parts.at(-1)), parents }
  }
  // Metadata only, for the explicitly mentioned project README. Existing,
  // excluded or inaccessible entries never count as missing. Writes still
  // recheck the path and require the normal version and approval.
  function missingReadme() {
    try {
      const target = locate('README.md')
      try { inspect(target.file, false) } catch (error) {
        return error.code === 'ENOENT' && locate('README.md').parents === target.parents
      }
    } catch { verify() }
    return false
  }
  function load(relative, missing = false) {
    return readChecked(() => locate(relative), missing)
  }
  // Match both path and descriptor, before reading a byte and again before
  // returning it. A swapped ancestor, a new hard link or a change fails closed.
  function readChecked(resolve, missing = false) {
    const target = resolve()
    const { file, parents } = target
    let stat
    try { stat = inspect(file, false) } catch (error) {
      if (missing && error.code === 'ENOENT' && resolve().parents === parents)
        return { ...target, id: 'new', version: 'new', text: '', bom: false }
      deny()
    }
    if (stat.size > limit) deny()
    const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0))
    try {
      function check() {
        const current = fs.fstatSync(fd, { bigint: true })
        if (!current.isFile() || stamp(stat) !== stamp(current) || stamp(stat) !== stamp(inspect(file, false)) ||
            resolve().parents !== parents) deny('CODE_WRITE_CONFLICT')
      }
      check()
      const raw = Buffer.alloc(Number(stat.size))
      if (fs.readSync(fd, raw, 0, raw.length, 0) !== raw.length) deny()
      check()
      const { text, bom } = decode(raw)
      if (key && text.includes(key)) deny()
      const id = identity(stat)
      return { ...target, id, version: digest(JSON.stringify([parents, stamp(stat), digest(raw)])), raw, text, bom }
    } finally { fs.closeSync(fd) }
  }
  async function walk(folder, signal) {
    const entries = [], queue = [folder]
    let scanned = 0, truncated = false
    while (queue.length && !truncated) {
      signal?.throwIfAborted()
      const parent = queue.shift()
      const target = parent ? locate(parent, true) : { file: root, parents: original }
      const children = []
      const dir = fs.opendirSync(target.file)
      try {
        for (let item; (item = dir.readSync());) {
          if (++scanned > 5000 || entries.length + children.length >= 2000) { truncated = true; break }
          if (scanned % 32 === 0) {
            await new Promise(resolve => setImmediate(resolve))
            signal?.throwIfAborted()
            verify()
          }
          const relative = parent ? `${parent}/${item.name}` : item.name
          if (!safePath(relative) || excludes(relative, item.isDirectory()) || sensitive.test(relative) || (key && relative.includes(key)) || item.isSymbolicLink() ||
              (!item.isFile() && !item.isDirectory())) continue
          const isDir = item.isDirectory()
          try { inspect(path.join(target.file, item.name), isDir) } catch { continue }
          children.push({ path: relative, kind: isDir ? 'folder' : 'file' })
        }
      } finally { dir.closeSync() }
      if (parent && locate(parent, true).parents !== target.parents) deny()
      verify()
      // Preserve breadth-first order across pages. A large build/ should
      // never displace the root manifest or consume the search budget first.
      children.sort((a, b) => entryRank(a) - entryRank(b) || a.path.localeCompare(b.path, 'zh-CN'))
      for (const child of children) if (child.kind === 'folder') queue.push(child.path)
      entries.push(...children)
    }
    return { entries, truncated }
  }
  async function list(folder = '', offset = 0, signal) {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 2000) deny()
    const { entries, truncated } = await walk(folder, signal)
    return { entries: entries.slice(offset, offset + 60), next: entries.length > offset + 60 ? offset + 60 : null, truncated }
  }
  async function read(relative, offset = 0, reportMissing = false) {
    if (!Number.isSafeInteger(offset)) deny()
    const { text, version } = load(relative, reportMissing)
    if (version === 'new') deny('CODE_FILE_MISSING')
    if (offset > text.length || offset < 0 || splitsPair(text, offset)) deny()
    const end = pageEnd(text, offset)
    return { path: relative, version, text: text.slice(offset, end), next: text.length > end ? end : null }
  }
  async function collect(signal, visit) {
    const { entries, truncated } = await walk('', signal)
    let bytes = 0, count = 0, skipped = 0
    for (const item of entries) {
      if (item.kind !== 'file') continue
      if (count % 16 === 0) await new Promise(resolve => setImmediate(resolve))
      signal?.throwIfAborted()
      if (++count > 1000) return { skipped, truncated: true }
      let file
      try { file = load(item.path) } catch { skipped++; continue }
      if ((bytes += file.raw.length) > 16 * 1024 * 1024 || visit(item.path, file) === false)
        return { skipped, truncated: true }
    }
    verify()
    return { skipped, truncated }
  }
  async function search(query, signal, forEdit = false) {
    let remaining = 8192
    if (typeof query !== 'string' || !query.trim() || query.length > 80 || !query.isWellFormed()) deny()
    const literal = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu')
    const matches = []
    const result = await collect(signal, (path, { text, version }) => {
      if (!literal.test(text)) return
      let line = 1
      for (const row of text.matchAll(/[^\r\n]+|\r\n|[\r\n]/g)) {
        if (/^[\r\n]/.test(row[0])) { line++; continue }
        const hit = literal.exec(row[0])
        if (!hit) continue
        const position = row.index + hit.index, length = hit[0].length
        matches.push({ path, line, version, position, length, offsets: matchPages(text, position, length),
          excerpt: row[0].slice(Math.max(0, hit.index - 90), hit.index + 210).toWellFormed() })
        // Capture the exact source and its version from the same guarded load.
        if (forEdit && remaining > 0) {
          let start = Math.max(0, position - 300), end = Math.min(text.length, position + length + 540)
          if (splitsPair(text, start) || text.slice(start - 1, start + 1) === '\r\n') start--
          if (splitsPair(text, end) || text.slice(end - 1, end + 1) === '\r\n') end++
          const context = text.slice(start, end)
          const cost = Buffer.byteLength(JSON.stringify(context))
          if (cost <= remaining) {
            matches.at(-1).context = context
            remaining -= cost
          }
        }
        if (matches.length >= 20) return false
      }
    })
    return { matches, ...result }
  }
  async function snapshot(signal) {
    const files = [], versions = []
    const result = await collect(signal, (path, { raw, version }) => {
      files.push({ path, data: raw })
      versions.push([path, version])
    })
    if (result.truncated) deny('CODE_SNAPSHOT_LIMIT')
    return { files, skipped: result.skipped, version: digest(JSON.stringify([versions, result.skipped])) }
  }
  async function propose({ path, version, find, replace }) {
    const current = load(path, version === 'new')
    if (version !== current.version) deny('CODE_WRITE_CONFLICT')
    const before = current.text
    // Exact text wins. Only translate line endings when the file has a
    // single convention. Never match just one half of a CRLF pair.
    const endings = new Set(before.match(/\r\n|\r|\n/g))
    const convert = (text, eol) => text.replace(/\r\n|\r|\n/g, eol)
    const original = before.includes(find) || endings.size !== 1 ? find : convert(find, [...endings][0])
    const start = before.indexOf(original), end = start + original.length
    if ((version === 'new' && original) || (version !== 'new' && !original && before) ||
        start < 0 || start !== before.lastIndexOf(original) ||
        (before[start - 1] === '\r' && before[start] === '\n') ||
        (before[end - 1] === '\r' && before[end] === '\n')) deny('CODE_EDIT_AMBIGUOUS')
    const eol = before.slice(start).match(/\r\n|\r|\n/)?.[0] ?? [...endings][0] ?? '\n'
    const after = before.slice(0, start) + convert(replace, eol) + before.slice(end)
    if (after === before || !after.isWellFormed() || (key && after.includes(key)) ||
        Buffer.byteLength(after) + 3 > limit) deny()
    const decoded = decode(Buffer.from((current.bom ? '\ufeff' : '') + after))
    if (decoded.bom !== current.bom || decoded.text !== after) deny()
    return { path, version, parent: digest(current.parents), before, after, bom: current.bom }
  }
  async function write(change, undo, check = () => {}) {
    const expected = undo ? change.afterVersion : change.version
    function confirmed() {
      check()
      const file = load(change.path, expected === 'new')
      if (expected !== file.version || change.parent !== digest(file.parents) ||
          file.text !== (undo ? change.after : change.before) || file.bom !== change.bom) deny('CODE_WRITE_CONFLICT')
      return file
    }
    const remove = undo && change.version === 'new'
    const raw = remove ? null : Buffer.from((change.bom ? '\ufeff' : '') + (undo ? change.before : change.after))
    let dispatched = false
    try {
      confirmed()
      const id = await mutate(raw, () => {
        const latest = confirmed()
        dispatched = true
        return latest
      })
      // The helper may already have committed. Complete verification even if
      // cancellation arrived in flight. Never automatically repeat a write.
      if (remove) return null
      const saved = load(change.path)
      if (saved.id !== id || !saved.raw.equals(raw)) deny('CODE_WRITE_UNKNOWN')
      return saved.version
    } catch (error) {
      if (!dispatched || error.message === 'CODE_WRITE_DISABLED')
        throw Object.assign(Error(error.message), { beforeWrite: true })
      if (error.message === 'CODE_WRITE_CONFLICT') throw error
      deny('CODE_WRITE_UNKNOWN')
    }
  }
  async function createSite(entries,check) {
    function prepare(){
      check()
      const targets=entries.map(({name})=>load(name,true))
      if(targets.some(t=>t.id!=='new'||t.parents!==original))deny('CODE_WRITE_CONFLICT')
      return targets[0]
    }
    prepare()
    if(await mutate(entries,prepare)!=='site')deny('CODE_WRITE_UNKNOWN')
  }
  return { createSite, rootId, list, read, search, propose, snapshot, verify, missingReadme, writable: Boolean(native && fs.existsSync(compiler)),
    // Main-process Git comparison only. Missing and unreadable are different.
    comparison(relative) {
      const file = load(relative, true)
      return file.id === 'new' ? null : originalText(file)
    },
    apply: (change, check) => write(change, false, check), restore: (point, check) => write(point, true, check) }
}

module.exports = { projectFiles, safePath, decode, originalText, sensitive }
