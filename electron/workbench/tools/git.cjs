const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFile } = require('node:child_process')
const { safePath, decode, sensitive } = require('./files.cjs')

// Keep trailing newlines part of each line. A missing final newline changes the
// last line, without inventing a blank line at the end of every source file.
const lines = text => text.match(/[^\n]*\n|[^\n]+$/g) || []
function patch(before, after) {
  const a = lines(before), b = lines(after)
  let first = 0, endA = a.length, endB = b.length
  while (first < endA && first < endB && a[first] === b[first]) first++
  while (endA > first && endB > first && a[endA - 1] === b[endB - 1]) { endA--; endB-- }
  const width = endB - first + 1
  const cells = (endA - first + 1) * width
  const coarse = cells > 1500000 || endA + endB - 2 * first > 16000
  if (coarse) return { diff: '', added: null, removed: null, truncated: true }
  const lengths = new Uint16Array(cells)
  const index = (i, j) => (i - first) * width + j - first
  for (let i = endA - 1; i >= first; i--) for (let j = endB - 1; j >= first; j--)
    lengths[index(i, j)] = a[i] === b[j] ? 1 + lengths[index(i + 1, j + 1)]
      : Math.max(lengths[index(i + 1, j)], lengths[index(i, j + 1)])
  let added = 0, removed = 0, i = Math.max(0, first - 3), j = i
  const rows = [], chunks = []
  function row(sign, text) {
    rows.push({ i, j, sign, text: sign + text.replace(/\r?\n$/, '') + (text.endsWith('\n') ? '' : '\n\\ No newline at end of file') })
    if (sign !== '+') i++
    if (sign !== '-') j++
  }
  while (i < first) row(' ', a[i])
  while (i < endA || j < endB) {
    if (i < endA && j < endB && a[i] === b[j]) row(' ', a[i])
    else if (j === endB || (i < endA && lengths[index(i + 1, j)] >= lengths[index(i, j + 1)])) {
      row('-', a[i]); removed++
    } else { row('+', b[j]); added++ }
  }
  while (i < Math.min(a.length, endA + 3)) row(' ', a[i])
  for (let k = 0; k < rows.length; k++) {
    if (rows[k].sign === ' ') continue
    const start = Math.max(0, k - 3), end = Math.min(rows.length, k + 4)
    if (chunks.length && chunks.at(-1).end >= start) chunks.at(-1).end = end
    else chunks.push({ start, end })
  }
  const range = (start, count) => `${start + (count ? 1 : 0)},${count}`
  const diff = chunks.map(({ start, end }) => {
    const from = rows[start], to = rows[end] || { i, j }
    return [`@@ -${range(from.i, to.i - from.i)} +${range(from.j, to.j - from.j)} @@`,
      ...rows.slice(start, end).map(r => r.text)].join('\n')
  }).join('\n')
  return { added, removed, diff: diff.slice(0, 65536).toWellFormed(), truncated: diff.length > 65536 }
}

const windows = process.platform === 'win32'
const git = windows ? path.join(process.env.ProgramFiles, 'Git', 'cmd', 'git.exe') : '/usr/bin/git'
const oid = /^[0-9a-f]{40}$/
function refuse() { throw Error('GIT_UNAVAILABLE') }
function stat(file, dir = false) {
  const info = fs.lstatSync(file, { bigint: true, throwIfNoEntry: false })
  if (!info) return null
  if (info.isSymbolicLink() || fs.realpathSync.native(file) !== file ||
      (dir ? !info.isDirectory() : !info.isFile() || info.nlink !== 1n || info.size > 8 * 1024 * 1024)) refuse()
  return [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':')
}

// Build an isolated metadata directory. Never execute Git in the repository,
// import config, inherit Git environment settings, or write the real index.
function metadata(root) {
  const base = path.join(root, '.git')
  const track = new Map()
  const check = (name, directory) => {
    const file = path.join(base, name)
    const version = stat(file, directory)
    track.set(file, { directory, version })
    return version
  }
  const read = name => check(name) ? fs.readFileSync(path.join(base, name)) : null
  if (!check('', true)) return null
  if (!check('objects', true) || !check('refs', true) || check('commondir')) refuse()
  if (check('objects/info', true) && (check('objects/info/alternates') || check('objects/info/http-alternates'))) refuse()
  check('objects/pack', true)
  let head = read('HEAD').toString('utf8').trim()
  if (head.startsWith('ref: refs/heads/')) {
    const ref = head.slice(5)
    if (!safePath(ref)) refuse()
    let parent = 'refs'
    for (const part of ref.split('/').slice(1, -1)) {
      parent += '/' + part
      if (!check(parent, true)) break
    }
    head = read(ref)?.toString('utf8').trim() ??
      read('packed-refs')?.toString('utf8').split(/\r?\n/).find(s => s.slice(41) === ref)?.slice(0, 40) ?? null
  }
  if (head !== null && !oid.test(head)) refuse()
  const index = read('index')
  const exclude = check('info', true) && read('info/exclude')
  return { head, index, exclude, objects: path.join(base, 'objects'),
    verify() {
      for (const [file, { directory, version }] of track) if (stat(file, directory) !== version) refuse()
    } }
}

async function gitReview(project, files, key, signal) {
  const { root } = project.directory()
  const empty = status => ({ status, changes: [], skipped: 0, truncated: false })
  let temp
  try {
    const state = metadata(root)
    if (!state) return empty('none')
    temp = fs.mkdtempSync(path.join(os.tmpdir(), 'aittco-review-'))
    for (const sub of ['refs', 'objects', 'info']) fs.mkdirSync(path.join(temp, sub))
    fs.writeFileSync(path.join(temp, 'HEAD'), (state.head || 'ref: refs/heads/empty') + '\n')
    if (state.index) fs.writeFileSync(path.join(temp, 'index'), state.index)
    if (state.exclude) fs.writeFileSync(path.join(temp, 'info', 'exclude'), state.exclude)
    const { SystemRoot, windir } = process.env
    const env = { SystemRoot, windir, HOME: temp, GIT_DIR: temp, GIT_WORK_TREE: root,
      GIT_OBJECT_DIRECTORY: state.objects, GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1',
      GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_NOSYSTEM: '1', GIT_ATTR_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: windows ? 'NUL' : '/dev/null', GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: '' }
    const timeout = AbortSignal.timeout(12000)
    const lifetime = signal ? AbortSignal.any([signal, timeout]) : timeout
    const run = (args, input) => new Promise((resolve, reject) => {
      files.verify()
      state.verify()
      const child = execFile(git, ['--no-pager', '-c', 'core.fsmonitor=false', ...args],
        { cwd: temp, windowsHide: true, env, signal: lifetime, encoding: 'buffer', maxBuffer: 10 * 1024 * 1024 },
        (error, data) => error ? reject(error) : resolve(data))
      child.stdin.on('error', () => {})
      child.stdin.end(input)
    })
    const result = empty('ready')
    const requests = [], objects = new Set()
    const accept = name => safePath(name) && !sensitive.test(name) && (!key || !name.includes(key))
    const enqueue = (name, kind, left, right) => {
      if (!accept(name)) { result.skipped++; return }
      if (requests.length >= 100) { result.truncated = true; return }
      requests.push({ name, kind, left, right })
      for (const id of [left, right]) if (id && !/^0+$/.test(id)) objects.add(id)
    }
    for (const kind of ['staged', 'unstaged']) {
      const data = await run(['diff', ...(kind === 'staged' ? ['--cached'] : []), '--no-ext-diff', '--no-textconv',
        '--ignore-submodules=all', '--no-renames', '--raw', '--abbrev=40', '-z', '--'])
      const items = data.toString('utf8').split('\0')
      for (let k = 0; k + 1 < items.length; k += 2) {
        const match = /^:(?:100[67]55|100644|000000) (?:100[67]55|100644|000000) ([0-9a-f]{40}) ([0-9a-f]{40}) [AMD]$/.exec(items[k])
        if (!match) { result.skipped++; continue }
        enqueue(items[k + 1], kind, match[1], kind === 'staged' ? match[2] : null)
      }
    }
    const others = await run(['ls-files', '--others', '--exclude-standard', '-z', '--'])
    for (const name of others.toString('utf8').split('\0')) if (name) enqueue(name, 'untracked', null, null)
    const blobs = new Map()
    if (objects.size) {
      const list = [...objects].join('\n') + '\n'
      const sizes = (await run(['cat-file', '--batch-check'], list)).toString().trim().split('\n')
      const ids = []
      let bytes = 0
      for (const line of sizes) {
        const [id, type, count] = line.split(' ')
        if (!objects.has(id) || type !== 'blob' || !(Number(count) <= 524288)) continue
        if ((bytes += Number(count)) <= 8 * 1024 * 1024) ids.push(id)
      }
      if (ids.length) {
        const data = await run(['cat-file', '--batch'], ids.join('\n') + '\n')
        let pos = 0
        for (const id of ids) {
          const end = data.indexOf(10, pos)
          const [got, type, size] = data.toString('utf8', pos, end).split(' ')
          if (id !== got || type !== 'blob' || end === -1) refuse()
          pos = end + 1 + Number(size)
          try { blobs.set(id, decode(data.subarray(end + 1, pos)).text) } catch { /* unavailable */ }
          pos++
        }
      }
    }
    const blob = id => !id || /^0+$/.test(id) ? '' : blobs.get(id)
    let total = 0
    for (const { name, kind, left, right } of requests) {
      lifetime.throwIfAborted()
      const before = blob(left)
      let after
      try { after = right ? blob(right) : files.comparison(name) ?? '' } catch { result.skipped++; continue }
      if (before === undefined || after === undefined || (key && (before.includes(key) || after.includes(key)))) {
        result.skipped++; continue
      }
      const change = patch(before, after)
      if ((total += change.diff.length) > 512 * 1024) { result.truncated = true; break }
      result.changes.push({ path: name, kind, ...change })
    }
    state.verify()
    files.verify()
    return result
  } catch {
    signal?.throwIfAborted()
    files.verify()
    return empty('unavailable')
  } finally {
    if (temp && path.dirname(temp) === os.tmpdir() && path.basename(temp).startsWith('aittco-review-'))
      fs.rmSync(temp, { recursive: true, force: true })
  }
}
module.exports = { gitReview, patch }
