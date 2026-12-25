const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFile, spawn } = require('node:child_process')
const { promisify } = require('node:util')
const { StringDecoder } = require('node:string_decoder')
const { pathToFileURL } = require('node:url')
const { safePath, decode, sensitive } = require('./files.cjs')

const source = path.join(__dirname, 'WindowsTerminal.cs')
const compiler = process.platform === 'win32' && process.arch === 'x64' && process.env.SystemRoot &&
  path.join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
const exec = promisify(execFile)
const limit = 65536
const unavailable = () => Error('TERMINAL_UNAVAILABLE')
const projectPath = value => safePath(value) && !/(?:^|\/)(?:com|lpt)[¹²³](?:\.|$)/i.test(value)
function terminalAvailable() {
  return Boolean(compiler && fs.existsSync(compiler) && fs.existsSync(source) && fs.existsSync(process.execPath))
}

// No PATH resolution, user-supplied environment, shell language or runtime flags.
function validateCommand(input) {
  const invalid = () => { throw Error('INVALID_COMMAND') }
  if (!input || Object.keys(input).length !== 2 || !Object.hasOwn(input, 'program') ||
      !Object.hasOwn(input, 'args') || input.program !== 'node' ||
      !Array.isArray(input.args) || !input.args.length || input.args.length > 24) invalid()
  const args = [...input.args]
  if (args.some(arg => typeof arg !== 'string' || !arg.length || arg.length > 512 || !arg.isWellFormed() ||
      /[\\:"<>|&;`$%*\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069]|(^|\/)\.\.(\/|$)|^\//u.test(arg) ||
      sensitive.test(arg)) || Buffer.byteLength(args.join(' ')) > 4096) invalid()
  const flag = args[0] === '--test' || args[0] === '--check'
  if (args[0] === '--check' && args.length !== 2) invalid()
  for (let i = flag ? 1 : 0; i < (flag ? args.length : 1); i++) {
    args[i] = args[i].replace(/^\.\//, '')
    if (!projectPath(args[i]) || args[i].startsWith('-') || !/\.[cm]?[jt]s$/iu.test(args[i])) invalid()
  }
  return { program: 'node', args }
}

// Reject missing targets before asking for approval or recording a command.
function checkSnapshot(snapshot, args) {
  const invalid = () => { throw Error('INVALID_SNAPSHOT') }
  if (!Array.isArray(snapshot?.files) || snapshot.files.length > 1000) invalid()
  let bytes = 0
  const names = new Set()
  for (const file of snapshot.files) {
    if (!projectPath(file?.path) || !Buffer.isBuffer(file.data) || file.data.length > 512 * 1024 ||
        (bytes += file.data.length) > 16 * 1024 * 1024 || names.has(file.path.toLowerCase())) invalid()
    names.add(file.path.toLowerCase())
  }
  const required = args[0].startsWith('--') ? args.slice(1) : args.slice(0, 1)
  if (!required.every(relative => names.has(relative.toLowerCase()))) invalid()
}

// Recheck and copy the approved bytes before yielding. Do not consult the original
// directory during execution, and never copy worker-created files back into it.
function freezeFiles(snapshot, args) {
  checkSnapshot(snapshot, args)
  return snapshot.files.map(file => {
    const data = Buffer.from(file.data)
    try { decode(data) } catch { throw Error('INVALID_SNAPSHOT') }
    return { relative: file.path, data }
  })
}

function capture(dir, onOutput) {
  const decoders = { stdout: new StringDecoder(), stderr: new StringDecoder() }
  const pending = { stdout: '', stderr: '' }
  const output = { stdout: '', stderr: '' }
  const paths = [[dir, '.'], [os.homedir(), '~']].flatMap(([base, display]) =>
    [pathToFileURL(base).href, base.replaceAll('\\', '\\\\'), base.replaceAll('\\', '/'), base]
      .map(value => [value, display]))
  let remaining = limit, clipped = false
  function emit(stream, line) {
    let text = line.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/gu, '')
    for (const [base, display] of paths) text = text.replaceAll(base, display)
    if (sensitive.test(text)) text = text.split('\n').map(line => sensitive.test(line) ? '[已隐藏敏感输出]' : line).join('\n')
    if (sensitive.test(text)) text = '[已隐藏敏感输出]\n'
    if (Buffer.byteLength(text) > remaining) {
      text = new StringDecoder().write(Buffer.from(text).subarray(0, remaining))
      clipped = true
    }
    remaining -= Buffer.byteLength(text)
    if (!text) return
    output[stream] += text
    onOutput?.({ stream, text })
  }
  function append(stream, bytes) {
    pending[stream] += decoders[stream].write(bytes)
    const index = pending[stream].lastIndexOf('\n')
    if (index >= 0) {
      emit(stream, pending[stream].slice(0, index + 1))
      pending[stream] = pending[stream].slice(index + 1)
    }
  }
  function finish() {
    for (const stream of ['stdout', 'stderr']) emit(stream, pending[stream] + decoders[stream].end())
    return { ...output, truncated: clipped }
  }
  return { append, finish }
}

function supervise(dir, options, args, timeoutMs, signal, onOutput) {
  return new Promise((resolve, reject) => {
    const host = spawn(path.join(dir, 'Terminal.exe'), [
      String(timeoutMs), ...args.map(arg => Buffer.from(arg).toString('base64')),
    ], { ...options, stdio: ['pipe', 'pipe', 'pipe'] })
    const captureOutput = capture(dir, onOutput)
    let pending = '', status, exitCode = null, failed = false, total = 0
    const cancel = () => host.stdin.end()
    const fail = () => { failed = true; cancel() }
    const timer = setTimeout(() => { failed = true; host.kill() }, timeoutMs + 10000)
    signal?.addEventListener('abort', cancel, { once: true })
    if (signal?.aborted) cancel()
    host.on('error', fail)
    host.stdin.on('error', () => {}) // host may already have exited
    host.stdout.on('error', fail)
    host.stderr.on('error', fail)
    host.stderr.resume()
    host.stdout.setEncoding('ascii').on('data', chunk => {
      if (failed) return
      pending += chunk
      try {
        for (let end; (end = pending.indexOf('\n')) >= 0;) {
          const line = pending.slice(0, end).trimEnd()
          pending = pending.slice(end + 1)
          if (status) return fail()
          const frame = /^(out|err) ([A-Za-z0-9+/=]+)$/.exec(line)
          if (frame) {
            const bytes = Buffer.from(frame[2], 'base64')
            if ((total += bytes.length) > limit) return fail()
            captureOutput.append(frame[1] === 'out' ? 'stdout' : 'stderr', bytes)
            continue
          }
          const done = /^end (exit|timeout|cancelled|truncated) (-?\d+)$/.exec(line)
          if (!done) return fail()
          status = done[1]
          if (status === 'exit') exitCode = Number(done[2])
        }
        if (pending.length > 8192) fail()
      } catch { fail() }
    })
    host.once('close', code => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
      if (failed || code !== 0 || !status || pending) return reject(unavailable())
      try {
        const output = captureOutput.finish()
        resolve({ ...output, truncated: output.truncated || status === 'truncated', exitCode,
          cancelled: status === 'cancelled', timedOut: status === 'timeout' })
      } catch { reject(unavailable()) }
    })
  })
}

async function runCommand({ program, args, snapshot, signal, onOutput, timeoutMs = 15000 }) {
  const start = performance.now()
  const duration = () => Math.round(performance.now() - start)
  const stopped = () => ({ exitCode: null, cancelled: true, timedOut: false,
    truncated: false, durationMs: duration(), stdout: '', stderr: '' })
  const command = validateCommand({ program, args })
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000) throw Error('INVALID_COMMAND')
  if (signal?.aborted) return stopped()
  const files = freezeFiles(snapshot, command.args)
  if (!terminalAvailable()) throw unavailable()
  const base = fs.realpathSync.native(os.tmpdir())
  const dir = fs.mkdtempSync(path.join(base, 'aittco-terminal-'))
  try {
    const { SystemRoot, windir, LOCALAPPDATA } = process.env
    const options = { cwd: dir, windowsHide: true, env: { SystemRoot, windir, LOCALAPPDATA, TEMP: dir, TMP: dir } }
    // Source may live in app.asar. The compiler and worker get physical files
    // only. Use the app's own runtime, including on machines without Node.
    fs.writeFileSync(path.join(dir, 'WindowsTerminal.cs'), fs.readFileSync(source), { flag: 'wx' })
    await exec(compiler, ['/nologo', '/noconfig', '/r:System.dll', '/platform:x64', '/out:Terminal.exe', 'WindowsTerminal.cs'],
      { ...options, timeout: 10000, maxBuffer: 16384, signal })
    const runtime = path.join(dir, 'runtime')
    const project = path.join(dir, 'project')
    fs.mkdirSync(runtime)
    fs.mkdirSync(project)
    await fs.promises.copyFile(process.execPath, path.join(runtime, 'node.exe'), fs.constants.COPYFILE_EXCL)
    if (process.versions.electron) {
      for (const name of ['icudtl.dat', 'snapshot_blob.bin', 'v8_context_snapshot.bin', 'ffmpeg.dll']) {
        await fs.promises.copyFile(path.join(path.dirname(process.execPath), name), path.join(runtime, name), fs.constants.COPYFILE_EXCL)
      }
    }
    for (const { relative, data } of files) {
      if (signal?.aborted) return stopped()
      const dest = path.join(project, relative)
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      fs.writeFileSync(dest, data, { flag: 'wx' })
    }
    if (signal?.aborted) return stopped()
    const result = await supervise(dir, options, command.args, timeoutMs, signal, onOutput)
    return { ...result, durationMs: duration() }
  } catch (error) {
    if (signal?.aborted && error.name === 'AbortError') return stopped()
    throw unavailable()
  } finally {
    if (path.dirname(dir) === base && path.basename(dir).startsWith('aittco-terminal-')) {
      await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 3 })
    }
  }
}

module.exports = { terminalAvailable, validateCommand, checkSnapshot, runCommand }
