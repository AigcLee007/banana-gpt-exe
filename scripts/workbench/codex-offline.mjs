// Inspect the installed candidate and complete only the stdio handshake.
// No account, thread, turn, tool, or model request is sent.
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { once } from 'node:events'

const cwd = mkdtempSync(join(tmpdir(), 'workbench-codex-'))
const exe = process.platform === 'win32' ? 'codex.exe' : 'codex'
const env = { CODEX_HOME: cwd, HOME: cwd, USERPROFILE: cwd, APPDATA: cwd, LOCALAPPDATA: cwd,
  TEMP: cwd, TMP: cwd, TMPDIR: cwd, PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
  HTTP_PROXY: 'http://127.0.0.1:1', HTTPS_PROXY: 'http://127.0.0.1:1' }
const options = { cwd, env, windowsHide: true, timeout: 15000, encoding: 'utf8' }
const required = {
  ClientRequest: ['initialize', 'thread/start', 'turn/start', 'turn/interrupt', 'thread/resume'],
  ClientNotification: ['initialized'],
  ServerRequest: ['item/commandExecution/requestApproval', 'item/fileChange/requestApproval'],
  ServerNotification: ['item/agentMessage/delta', 'turn/completed', 'item/completed'],
}
try {
  writeFileSync(join(cwd, 'config.toml'), 'check_for_update_on_startup = false\n[analytics]\nenabled = false\n')
  const version = execFileSync(exe, ['--version'], options).trim()
  const schema = join(cwd, 'schema')
  execFileSync(exe, ['app-server', 'generate-json-schema', '--out', schema], options)
  for (const [file, names] of Object.entries(required)) {
    const data = JSON.parse(readFileSync(join(schema, file + '.json'), 'utf8'))
    const methods = new Set(data.oneOf.flatMap(item => item.properties.method.enum))
    for (const name of names) if (!methods.has(name)) throw Error(`Missing method ${name}`)
  }
  const child = spawn(exe, ['app-server', '--stdio'], { ...options, stdio: ['pipe', 'pipe', 'ignore'] })
  const closed = once(child, 'close')
  const lines = createInterface({ input: child.stdout })
  let ready = false
  child.stdin.on('error', () => { ready = false })
  lines.on('line', line => {
    let response
    try { response = JSON.parse(line) } catch { return }
    if (response.id !== 1 || !response.result?.userAgent || ready) return
    ready = true
    child.stdin.end(JSON.stringify({ method: 'initialized' }) + '\n')
  })
  child.stdin.write(JSON.stringify({ id: 1, method: 'initialize',
    params: { clientInfo: { name: 'workbench_offline_check', version: '1.0' } } }) + '\n')
  const [code] = await closed
  if (!ready || code !== 0) throw Error('Local app-server initialization failed')
  console.log(JSON.stringify({ version, platform: process.platform, arch: process.arch,
    required, initialized: true, modelTurns: 0, gatewayVerified: false }))
} finally {
  rmSync(cwd, { recursive: true, force: true, maxRetries: 4 })
}
