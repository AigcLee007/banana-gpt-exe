const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const net = require('node:net')
const { spawn, execFile } = require('node:child_process')
const exec = require('node:util').promisify(execFile)
const { setTimeout: delay } = require('node:timers/promises')
const { sensitive, safePath } = require('./files.cjs')

const invalid = () => { throw Error('INVALID_PROJECT_COMMAND') }
const branch = /^[a-zA-Z0-9][\w/.-]{0,127}$/
const packageName = /^(?:@[\w.-]+\/)?[a-z0-9][\w.-]*(?:@[\w.^~-]+)?$/i
function gitArgs(args) {
  const [cmd, ...rest] = args
  const file = value => safePath(value) && !value.startsWith('-')
  const ref = value => branch.test(value) && !value.includes('..') && !value.endsWith('.lock')
  switch (cmd) {
    case '--version': case 'init': return !rest.length
    case 'status': return rest.every(s => ['-s', '--short', '--branch', '--porcelain'].includes(s))
    case 'log': return rest.every(s => ['--oneline', '--graph', '--decorate'].includes(s) || /^-\d{1,3}$/.test(s))
    case 'diff': return rest.every(s => ['--stat', '--staged', '--cached', '--', '--name-only'].includes(s) || file(s))
    case 'branch': return !rest.length || (rest.length === 1 && (rest[0] === '--show-current' || ref(rest[0])))
    case 'switch': return (rest.length === 1 || (rest.length === 2 && rest[0] === '-c')) && ref(rest.at(-1))
    case 'add': {
      const files = rest[0] === '--' ? rest.slice(1) : rest
      return files.length > 0 && files.every(file)
    }
    case 'commit': return rest.length === 2 && rest[0] === '-m' && !!rest[1].trim()
    default: return false
  }
}

function directory(root, cwd = '') {
  if (!cwd || cwd === '.') return root
  if (!safePath(cwd)) invalid()
  let current = root
  for (const segment of cwd.split('/')) {
    current = path.join(current, segment)
    const stat = fs.lstatSync(current)
    if (!stat.isDirectory() || stat.isSymbolicLink() ||
      fs.realpathSync.native(current).toLowerCase() !== current.toLowerCase()) invalid()
  }
  return current
}

// Generated scripts remain excluded from source browsing, editing and isolated
// snapshots. Only a trusted host command may name a dist entry point.
function hostScript(value) {
  return typeof value === 'string' && value.length <= 240 && !value.startsWith('-') &&
    value.split('/').every((part, index, parts) =>
      (index < parts.length - 1 && /^dist$/i.test(part)) || safePath(part))
}

function validateProjectCommand({ program, args, action, port, cwd = '' }) {
  if (typeof cwd !== 'string' || (cwd && cwd !== '.' && !safePath(cwd))) invalid()
  if (!['run', 'start', 'status', 'stop', 'open', 'input', 'read', 'close'].includes(action) || !['node', 'npm', 'git', 'pnpm', 'yarn', 'powershell', 'cmd'].includes(program) ||
      !Array.isArray(args) || args.length > 64 || args.some(s => typeof s !== 'string' || !s.length ||
        !s.isWellFormed() || s.length > 1024 || /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s) ||
        sensitive.test(s) || /(?:gh[pousr]_|github_pat_|npm_)[\w-]{12,}/i.test(s)) ||
      Buffer.byteLength(JSON.stringify(args)) > 8192) invalid()
  if (program === 'cmd') {
    if (!['open', 'input', 'read', 'close'].includes(action) || port !== 0 || args.length !== Number(action === 'input')) invalid()
    return
  }
  if (!['run', 'start', 'status', 'stop'].includes(action)) invalid()
  if (action === 'status' || action === 'stop') {
    if (args.length || port !== 0) invalid()
    return
  }
  if (action === 'start' ? !Number.isInteger(port) || port < 1024 || port > 65535 : port !== 0) invalid()
  const [cmd, ...rest] = args
  const service = action === 'start'
  if (!cmd) invalid()
  if (program === 'powershell') {
    if (args.length !== 1) invalid()
    return
  }
  if (program === 'pnpm' || program === 'yarn' || (program === 'npm' && args.some(a => /^(-w|--workspace(s)?)(=|$)/.test(a)))) {
    if (!args.every(a => /^[a-zA-Z0-9@_./:=,^~*+!-]+$/.test(a) && !a.includes('..') && !a.startsWith('/'))) invalid()
    return
  }
  if (program === 'git') {
    if (service || !gitArgs(args)) invalid()
    return
  }
  if (!service && cmd === '--version' && !rest.length) return
  if (program === 'node') {
    if (!service && ['--test', '--check'].includes(cmd) && rest.every(hostScript)) return
    if (!hostScript(cmd) || !/\.[cm]?[jt]s$/i.test(cmd)) invalid()
    return
  }
  if (!service && ['install', 'ci', 'i', 'uninstall'].includes(cmd)) {
    if (rest.every(s => ['-D','--save-dev','--save-exact','--ignore-scripts','--offline','--legacy-peer-deps'].includes(s)
      || (cmd !== 'ci' && packageName.test(s)))) return
    invalid()
  }
  if (!service && cmd === 'run' && !rest.length) return
  if (cmd === 'run' && /^[\w][\w:.-]*$/.test(rest[0] || '')) rest.shift()
  else if (cmd !== 'start' && (service || cmd !== 'test')) invalid()
  if (rest.length && (rest[0] !== '--' || rest.slice(1).some(s => !/^[\w./:=,@+-]+$/.test(s)))) invalid()
}

// Resolve installed programs outside the repository. Never resolve a project-local
// git.exe, npm.cmd, shell alias or Electron's own process.execPath.
function invocation(root, program, args, boundary) {
  const base = process.env.ProgramFiles
  const node = path.join(base, 'nodejs', 'node.exe')
  const git = path.join(base, 'Git', 'cmd', 'git.exe')
  const npm = path.join(path.dirname(node), 'node_modules', 'npm', 'bin', 'npm-cli.js')
  const global = path.join(process.env.APPDATA, 'npm')
  const system = path.join(process.env.SystemRoot, 'System32')
  const ps = path.join(system, 'WindowsPowerShell', 'v1.0')
  const env = {}
  for (const name of ['SystemRoot','WINDIR','USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','TMP','ProgramData',
    'ProgramFiles','ProgramFiles(x86)','HOMEDRIVE','HOMEPATH','USERNAME','PATHEXT','COMSPEC']) {
    if (process.env[name]) env[name] = process.env[name]
  }
  Object.assign(env, {
    PATH: [path.dirname(node), path.dirname(git), system, ps, env.SystemRoot, global].join(';'),
    COREPACK_ENABLE_DOWNLOAD_PROMPT: '0', COREPACK_ENABLE_AUTO_PIN: '0', CI: 'true', BROWSER: 'none', NO_COLOR: '1', GIT_TERMINAL_PROMPT: '0', GIT_CEILING_DIRECTORIES: path.dirname(root),
    npm_config_audit: 'false', npm_config_fund: 'false', npm_config_update_notifier: 'false',
  })
  if (program === 'cmd') {
    env.AITTCO_CONSOLE = '1'
    delete env.CI
    return { env, argv: [path.join(system, 'cmd.exe'), '/D', '/Q', '/K', 'chcp 65001>nul'] }
  }
  if (program === 'powershell') {
    const script = '[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); $ErrorActionPreference="Stop"; ' +
      args[0] + '\nif (!$?) { exit 1 }; if ($null -ne $LASTEXITCODE) { exit $LASTEXITCODE }'
    return { env, argv: [path.join(ps, 'powershell.exe'), '-NoLogo', '-NonInteractive', '-NoProfile',
      '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')] }
  }
  if (program === 'pnpm' || program === 'yarn') {
    const home = path.join(global, 'node_modules', program)
    const native = path.join(home, 'pnpm.exe')
    const core = path.join(path.dirname(node), 'node_modules', 'corepack', 'dist', program + '.js')
    // Respect a workspace's pinned manager even if a different global version exists.
    if (fs.existsSync(core)) {
      for (let dir = root; ; dir = path.dirname(dir)) {
        const manifest = path.join(dir, 'package.json')
        if (fs.existsSync(manifest)) {
          let pinned
          try { pinned = JSON.parse(fs.readFileSync(manifest, 'utf8')).packageManager } catch {}
          if (pinned) {
            if (typeof pinned !== 'string' || !pinned.startsWith(program + '@')) throw Error('MANAGER_MISMATCH')
            return { env, argv: [node, core, ...args] }
          }
        }
        if (dir === boundary || dir === path.dirname(dir)) break
      }
    }
    const cli = path.join(home, 'bin', program === 'pnpm' ? 'pnpm.cjs' : 'yarn.js')
    if (program === 'pnpm' && fs.existsSync(native)) return { env, argv: [native, ...args] }
    if (fs.existsSync(cli)) return { env, argv: [node, cli, ...args] }
    if (!fs.existsSync(core)) throw Error('MANAGER_MISSING')
    return { env, argv: [node, core, ...args] }
  }
  if (program === 'git') {
    if (!['init', '--version'].includes(args[0]) && !fs.existsSync(path.join(root, '.git'))) throw Error('PROJECT_GIT_ROOT')
    return { env, argv: [git, '--no-pager', '-c', 'color.ui=false', ...args] }
  }
  if (program === 'npm' && args[0] !== '--version' && !fs.existsSync(path.join(root, 'package.json'))) throw Error('PROJECT_PACKAGE')
  return { env, argv: [node, ...(program === 'npm' ? [npm] : []), ...args] }
}

async function compile() {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'aittco-project-'))
  const file = path.join(dir, 'ProjectProcess.cs')
  const exe = path.join(dir, 'ProjectProcess.exe')
  async function clean() {
    for (const item of [file, exe]) await fs.promises.unlink(item).catch(() => {})
    await fs.promises.rmdir(dir).catch(() => {})
  }
  try {
    await fs.promises.writeFile(file, fs.readFileSync(path.join(__dirname, 'ProjectProcess.cs')), { flag: 'wx' })
    const compiler = path.join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
    await exec(compiler, ['/nologo', '/platform:x64', '/out:' + exe, file], { cwd: dir, windowsHide: true, timeout: 30000 })
    return { exe, clean }
  } catch { await clean(); throw Error('HOST_UNAVAILABLE') }
}
function listening(port) {
  return new Promise(resolve => {
    const socket = net.createConnection({ host: '127.0.0.1', port })
    const done = ok => { socket.destroy(); resolve(ok) }
    socket.setTimeout(500, () => done(false))
    socket.once('connect', () => done(true)).once('error', () => done(false))
  })
}
function startProcess(exe, root, key, spec, lifetime, onOutput) {
  const started = Date.now()
  const cwd = directory(root, spec.cwd)
  const { env, argv } = invocation(cwd, spec.program, spec.args, root)
  if (spec.action === 'start') { env.HOST = '127.0.0.1'; env.PORT = String(spec.port) }
  const child = spawn(exe, argv, { cwd, env, windowsHide: true, shell: false, stdio: ['pipe','pipe','pipe'] })
  const output = { stdout: '', stderr: '', truncated: false }
  let remaining = 48000, stopped = false, timedOut = false, done = false, exitCode = null
  const interactive = spec.action === 'open'
  let updates = onOutput
  const redact = line => (line.includes(key) || sensitive.test(line) || /(?:gh[pousr]_|github_pat_|npm_)[\w-]{12,}/i.test(line))
    ? '[已隐藏敏感输出]\n' : line.replaceAll(root, '<project>').replaceAll(root.replaceAll('\\', '/'), '<project>')
      .replaceAll(os.homedir(), '<home>').replaceAll(os.homedir().replaceAll('\\', '/'), '<home>')
  const partial = { stdout: '', stderr: '' }
  const read = () => ({ ...output, stdout: output.stdout + partial.stdout, stderr: output.stderr + partial.stderr,
    exitCode, cancelled: stopped, timedOut, durationMs: Date.now() - started, running: !done, port: spec.port })
  for (const stream of ['stdout', 'stderr']) {
    let pending = ''
    function write(line) {
      if (!line || !remaining) return
      const clean = redact(line)
      if (interactive) {
        if (output[stream].length + clean.length > 16000) output.truncated = true
        output[stream] = (output[stream] + clean).slice(-16000)
        return
      }
      output[stream] += clean.slice(0, remaining)
      remaining -= Math.min(clean.length, remaining)
      if (!remaining) output.truncated = true
      updates?.(read())
    }
    child[stream].setEncoding('utf8').on('data', chunk => {
      if (!remaining) return
      pending += chunk
      const index = pending.lastIndexOf('\n')
      if (index >= 0) { write(pending.slice(0, index + 1)); pending = pending.slice(index + 1) }
      if (pending.length > 65536) { pending = ''; output.truncated = true; if (!interactive) remaining = 0 }
      if (interactive) partial[stream] = redact(pending).slice(-4000)
    }).on('end', () => { partial[stream] = ''; write(pending) })
  }
  child.stdin.on('error', () => {})
  function stop() {
    if (!done && !stopped) { stopped = true; child.stdin.end() }
  }
  lifetime.addEventListener('abort', stop, { once: true })
  const timer = spec.action === 'run' ? setTimeout(() => { timedOut = true; stop() }, 15 * 60 * 1000) : null
  const closed = new Promise(resolve => {
    child.on('error', () => { output.stderr = '启动失败，请检查系统安装。' })
    child.once('close', code => {
      done = true
      exitCode = code
      clearTimeout(timer)
      lifetime.removeEventListener('abort', stop)
      resolve(read())
    })
  })
  function input(line) {
    if (done || stopped || !interactive || child.stdin.writableNeedDrain) throw Error('CONSOLE_CLOSED')
    child.stdin.write(line + '\r\n', 'utf8')
  }
  return { read, closed, stop, input, detach() { updates = undefined } }
}

// A host belongs to one native grant. A dev server may outlive a successful
// model turn, but never the grant or the supervisor's parent pipe.
function createProjectTerminal({ root, key, signal }) {
  let service, active, compiling
  const consoles = new Map()
  const empty = { running: false, port: 0, stdout: '', stderr: '' }
  async function closeConsole(slot) {
    const proc = consoles.get(slot)
    if (!proc) return empty
    proc.stop()
    const result = await proc.closed
    if (consoles.get(slot) === proc) consoles.delete(slot)
    return result
  }
  const status = () => service?.read() ?? { running: false, port: 0, stdout: '', stderr: '' }
  async function stop() {
    if (!service) return status()
    const current = service
    current.stop()
    const result = await current.closed
    if (current === service) service = undefined
    return result
  }
  signal.addEventListener('abort', () => {
    active?.stop()
    const closed = Promise.all([stop(), active?.closed, closeConsole('manual'), closeConsole('agent')])
    if (compiling) void compiling.then(async host => { await closed; await host.clean() }).catch(() => {})
  }, { once: true })
  async function execute(spec, request, check, onOutput, beforeSpawn = check, runId, slot = 'agent') {
    validateProjectCommand(spec)
    check()
    request.throwIfAborted()
    signal.throwIfAborted()
    if (JSON.stringify(spec).includes(key)) invalid()
    if (spec.program === 'cmd' && spec.action !== 'open') {
      const proc = consoles.get(slot)
      beforeSpawn()
      if (spec.action === 'close') return closeConsole(slot)
      if (spec.action === 'input') {
        if (!proc) throw Error('CONSOLE_CLOSED')
        proc.runId = runId
        proc.input(spec.args[0])
        await delay(250)
        check()
      }
      return proc?.read() ?? empty
    }
    if (spec.action === 'status') return status()
    if (spec.action === 'stop') return stop()
    if (spec.action === 'start' && (status().running || await listening(spec.port))) throw Error('PROJECT_PORT_BUSY')
    const host = await (compiling ??= compile().catch(error => { compiling = undefined; throw error }))
    check()
    request.throwIfAborted()
    signal.throwIfAborted()
    beforeSpawn()
    if (spec.action === 'open') {
      if (consoles.get(slot)?.read().running) throw Error('CONSOLE_BUSY')
      const consoleProc = startProcess(host.exe, root, key, spec, signal)
      consoleProc.runId = runId
      consoles.set(slot, consoleProc)
      return consoleProc.read()
    }
    const proc = active = startProcess(host.exe, root, key, spec, signal, onOutput)
    request.addEventListener('abort', proc.stop, { once: true })
    try {
      if (spec.action === 'run') return await proc.closed
      const until = Date.now() + 60000
      while (proc.read().running && Date.now() < until && !request.aborted && !signal.aborted) {
        if (await listening(spec.port)) {
          check()
          request.throwIfAborted()
          signal.throwIfAborted()
          if (proc.read().running) {
            proc.runId = runId
            service = proc
            proc.detach()
            return { ...status(), url: 'http://127.0.0.1:' + spec.port }
          }
        }
        await delay(200)
      }
      proc.stop()
      return { ...await proc.closed, ready: false }
    } finally {
      if (service !== proc) proc.stop()
      request.removeEventListener('abort', proc.stop)
      active = undefined
    }
  }
  return { execute, status, stop, interrupt: id => Promise.all([
    service?.runId === id && stop(), consoles.get('agent')?.runId === id && closeConsole('agent'),
  ]) }
}
module.exports = { createProjectTerminal, validateProjectCommand }
