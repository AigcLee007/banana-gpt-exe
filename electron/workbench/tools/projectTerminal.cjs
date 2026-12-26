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

function validateProjectCommand({ program, args, action, port }) {
  if (!['run', 'start', 'status', 'stop'].includes(action) || !['node', 'npm', 'git'].includes(program) ||
      !Array.isArray(args) || args.length > 64 || args.some(s => typeof s !== 'string' || !s.length ||
        !s.isWellFormed() || s.length > 1024 || /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s) ||
        sensitive.test(s) || /(?:gh[pousr]_|github_pat_|npm_)[\w-]{12,}/i.test(s)) ||
      Buffer.byteLength(JSON.stringify(args)) > 8192) invalid()
  if (action === 'status' || action === 'stop') {
    if (args.length || port !== 0) invalid()
    return
  }
  if (action === 'start' ? !Number.isInteger(port) || port < 1024 || port > 65535 : port !== 0) invalid()
  const [cmd, ...rest] = args
  const service = action === 'start'
  if (!cmd) invalid()
  if (program === 'git') {
    if (service || !gitArgs(args)) invalid()
    return
  }
  if (!service && cmd === '--version' && !rest.length) return
  if (program === 'node') {
    if (!service && ['--test', '--check'].includes(cmd) && rest.every(s => safePath(s) && !s.startsWith('-'))) return
    if (!safePath(cmd) || cmd.startsWith('-') || !/\.[cm]?[jt]s$/i.test(cmd)) invalid()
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
function invocation(root, program, args) {
  const base = process.env.ProgramFiles
  const node = path.join(base, 'nodejs', 'node.exe')
  const git = path.join(base, 'Git', 'cmd', 'git.exe')
  const npm = path.join(path.dirname(node), 'node_modules', 'npm', 'bin', 'npm-cli.js')
  const env = {}
  for (const name of ['SystemRoot','WINDIR','USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','TMP','ProgramData',
    'ProgramFiles','ProgramFiles(x86)','HOMEDRIVE','HOMEPATH','USERNAME','PATHEXT','COMSPEC']) {
    if (process.env[name]) env[name] = process.env[name]
  }
  Object.assign(env, {
    PATH: [path.dirname(node), path.dirname(git), path.join(env.SystemRoot, 'System32'), env.SystemRoot].join(';'),
    CI: 'true', BROWSER: 'none', NO_COLOR: '1', GIT_TERMINAL_PROMPT: '0', GIT_CEILING_DIRECTORIES: path.dirname(root),
    npm_config_audit: 'false', npm_config_fund: 'false', npm_config_update_notifier: 'false',
  })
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
  const { env, argv } = invocation(root, spec.program, spec.args)
  if (spec.action === 'start') { env.HOST = '127.0.0.1'; env.PORT = String(spec.port) }
  const child = spawn(exe, argv, { cwd: root, env, windowsHide: true, shell: false, stdio: ['pipe','pipe','pipe'] })
  const output = { stdout: '', stderr: '', truncated: false }
  let remaining = 48000, stopped = false, timedOut = false, done = false, exitCode = null
  let updates = onOutput
  const read = () => ({ ...output, exitCode, cancelled: stopped, timedOut, durationMs: Date.now() - started,
    running: !done, port: spec.port })
  for (const stream of ['stdout', 'stderr']) {
    let pending = ''
    function write(line) {
      if (!line || !remaining) return
      const clean = (line.includes(key) || sensitive.test(line) || /(?:gh[pousr]_|github_pat_|npm_)[\w-]{12,}/i.test(line))
        ? '[已隐藏敏感输出]\n' : line.replaceAll(root, '<project>').replaceAll(root.replaceAll('\\', '/'), '<project>')
          .replaceAll(os.homedir(), '<home>').replaceAll(os.homedir().replaceAll('\\', '/'), '<home>')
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
      if (pending.length > 65536) { pending = ''; output.truncated = true; remaining = 0 }
    }).on('end', () => write(pending))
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
  return { read, closed, stop, detach() { updates = undefined } }
}

// A host belongs to one native grant. A dev server may outlive a successful
// model turn, but never the grant or the supervisor's parent pipe.
function createProjectTerminal({ root, key, signal }) {
  let service, active, compiling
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
    const closed = Promise.all([stop(), active?.closed])
    if (compiling) void compiling.then(async host => { await closed; await host.clean() }).catch(() => {})
  }, { once: true })
  async function execute(spec, request, check, onOutput, beforeSpawn = check, runId) {
    validateProjectCommand(spec)
    check()
    if (spec.action === 'status') return status()
    if (spec.action === 'stop') return stop()
    if (spec.action === 'start' && (status().running || await listening(spec.port))) throw Error('PROJECT_PORT_BUSY')
    const host = await (compiling ??= compile().catch(error => { compiling = undefined; throw error }))
    check()
    request.throwIfAborted()
    signal.throwIfAborted()
    beforeSpawn()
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
  return { execute, status, stop, interrupt: id => service?.runId === id ? stop() : undefined }
}
module.exports = { createProjectTerminal, validateProjectCommand }
