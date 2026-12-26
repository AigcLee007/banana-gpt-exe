// One pinned stdio child and one authenticated loopback Responses endpoint per turn.
// Only the owner of `forward` has site credentials. No CLI state is reused across runs.
const { spawn } = require('node:child_process')
const { randomBytes } = require('node:crypto')
const { once } = require('node:events')
const fs = require('node:fs/promises')
const { createServer } = require('node:http')
const { tmpdir } = require('node:os')
const { basename, dirname, isAbsolute, join } = require('node:path')
const { createInterface } = require('node:readline')
const { createSession } = require('./codexStream.cjs')

const allowed = new Set(['BAD_AGENT_RESPONSE', 'BAD_REQUEST', 'BAD_TOOL_ARGUMENTS', 'BAD_TOOL_RESULT',
  'TOOL_USAGE_UNKNOWN', 'TOOL_BUDGET', 'TOOL_FAILED', 'AGENT_CANCELLED', 'AGENT_INTERRUPTED',
  'AGENT_SERVICE_UNAVAILABLE', 'UNAUTHORIZED', 'INSUFFICIENT_BALANCE', 'FORBIDDEN', 'RATE_LIMITED',
  'MODEL_UNAVAILABLE', 'AGENT_RESULT_UNKNOWN', 'NETWORK_ERROR', 'TIMEOUT', 'STALE_PROFILE', 'CODEX_UNAVAILABLE',
  'CONTEXT_LIMIT', 'BAD_CATALOG', 'CHECKPOINT_FAILED', 'TASK_CHANGED', 'AGENT_INCOMPLETE', 'AGENT_GATEWAY_ERROR'])
const safe = (error, fallback) => Error(allowed.has(error?.message) ? error.message : fallback)
const blocked = 'http://127.0.0.1:1'
function environment(home, token) {
  return { CODEX_HOME: home, HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home,
    TEMP: home, TMP: home, TMPDIR: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home, PATH: '',
    ...(process.platform === 'win32' && { SystemRoot: process.env.SystemRoot }),
    HTTP_PROXY: blocked, HTTPS_PROXY: blocked, ALL_PROXY: blocked, NO_PROXY: '127.0.0.1',
    WORKBENCH_LOOPBACK: token }
}

const config = origin => `
model_provider = "workbench"
approval_policy = "never"
sandbox_mode = "read-only"
web_search = "disabled"
check_for_update_on_startup = false
cli_auth_credentials_store = "file"
[analytics]
enabled = false
[feedback]
enabled = false
[history]
persistence = "none"
[agents]
enabled = false
[features]
enable_request_compression = false
api_key_model_discovery = false
apps = false
plugins = false
hooks = false
shell_tool = false
shell_snapshot = false
unified_exec = false
image_generation = false
computer_use = false
browser_use = false
in_app_browser = false
unbounded_connection_retries = false
[model_providers.workbench]
name = "Workbench"
base_url = "${origin}/v1"
wire_api = "responses"
env_key = "WORKBENCH_LOOPBACK"
request_max_retries = 0
stream_max_retries = 0
supports_websockets = false
`

async function cleanup(home, root) {
  if (!home || dirname(home) !== root || !basename(home).startsWith('workbench-core-')) return
  if (await fs.realpath(home) !== home || !(await fs.lstat(home)).isDirectory()) return
  await fs.rm(home, { recursive: true, force: true, maxRetries: 5 })
}

async function readRequest(req) {
  let bytes = 0
  const chunks = []
  for await (const chunk of req) {
    if ((bytes += chunk.length) > 4 * 1024 * 1024) throw Error('BAD_REQUEST')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

async function runCodex({ executable, model, input, instructions = '', tools = [], execute, forward,
  signal, publish = () => {}, maxRounds = 4, maxCalls = 8, maxTokens = 32768, assertSafe, holdSuffix, onUsage, answerOnly }) {
  if (typeof executable !== 'string' || !isAbsolute(executable) || typeof model !== 'string' ||
      !/^[a-zA-Z0-9_.-]{1,256}$/.test(model) || typeof instructions !== 'string' ||
      !Array.isArray(input) || !input.length || input.length > 101 || input.length % 2 !== 1 ||
      input.some((x, i) => x?.role !== (i % 2 ? 'assistant' : 'user') ||
        typeof x.content !== 'string' || !x.content.trim()) ||
      !Array.isArray(tools) || tools.length > 64 || tools.some(tool => typeof tool?.description !== 'string') ||
      (tools.length && typeof execute !== 'function') ||
      typeof forward !== 'function' || typeof publish !== 'function' || !signal ||
      ![maxCalls, maxRounds, maxTokens].every(n => Number.isSafeInteger(n) && n > 0) ||
      maxCalls > 32 || maxRounds > 16) throw Error('BAD_REQUEST')
  if (signal.aborted) throw Error('AGENT_CANCELLED')
  input = input.map(({ role, content }) => ({ role, content }))
  try {
    tools = structuredClone(tools)
    assertSafe?.(model)
    assertSafe?.(instructions)
    for (const message of input) assertSafe?.(message.content)
    assertSafe?.(JSON.stringify(tools))
  } catch { throw Error('BAD_REQUEST') }
  const session = createSession({ model, input, instructions, tools, maxRounds, maxCalls, maxTokens,
    assertSafe, holdSuffix, onUsage, answerOnly })
  const token = randomBytes(32).toString('hex')
  const controller = new AbortController()
  const lifetime = controller.signal
  let root, home, child, closed, threadId, turnId, host, deadline, lines, settle
  let active = false, requests = 0, pending = 1, visible = '', lastItem
  const done = new Promise(resolve => { settle = resolve })
  function send(message) {
    if (child?.stdin.writable) child.stdin.write(JSON.stringify(message) + '\n')
  }
  function finish(error, result) {
    if (lifetime.aborted) return
    if (error && turnId) send({ id: 4, method: 'turn/interrupt', params: { threadId, turnId } })
    controller.abort()
    settle({ error, result })
  }
  const fail = (error, fallback = 'CODEX_UNAVAILABLE') => finish(safe(error, fallback))
  const abort = () => fail(Error('AGENT_CANCELLED'))
  const unavailable = () => fail(null, requests ? 'AGENT_RESULT_UNKNOWN' : 'CODEX_UNAVAILABLE')

  async function relay(req, res) {
    if (lifetime.aborted || !active || req.method !== 'POST' || req.url !== '/v1/responses' ||
        req.headers.host !== host || req.headers.authorization !== 'Bearer ' + token ||
        req.headers['content-encoding'] || req.headers.origin) {
      res.writeHead(403).end()
      return
    }
    const body = session.request(await readRequest(req))
    if (lifetime.aborted) return
    requests++
    res.on('close', () => { if (!res.writableEnded) unavailable() })
    const response = await forward(body, lifetime)
    if (lifetime.aborted) {
      void response.body?.cancel().catch(() => {})
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' })
    let sequence = 0
    await session.relay(response, lifetime, frame => {
      if (lifetime.aborted) return
      res.write(`event: ${frame.type}\ndata: ${JSON.stringify({ ...frame, sequence_number: sequence++ })}\n\n`)
    })
    res.end()
  }
  const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, (req, res) => {
    res.on('error', unavailable)
    relay(req, res).catch(error => fail(error, 'AGENT_RESULT_UNKNOWN'))
  })

  async function dispatch({ id, method, params }) {
    if (method !== 'item/tool/call' || !active || params.threadId !== threadId || params.turnId !== turnId) {
      const result = method === 'item/permissions/requestApproval' ? { permissions: {}, scope: 'turn' }
        : method.endsWith('/requestApproval') ? { decision: 'decline' } : undefined
      send(result ? { id, result } : { id, error: { code: -32601, message: 'Denied' } })
      throw Error('FORBIDDEN')
    }
    const call = session.take(params)
    const value = await execute(call, lifetime)
    if (!lifetime.aborted) send({ id, result: session.reply(call.id, value) })
  }
  function receive(line) {
    if (lifetime.aborted) return
    const { id, result, method, params, error } = JSON.parse(line)
    if (id != null && method) {
      void dispatch({ id, method, params }).catch(err => fail(err, 'TOOL_FAILED'))
      return
    }
    if (id != null) {
      if (id !== pending++ || error || !result) return unavailable()
      if (id === 1) {
        send({ method: 'initialized' })
        send({ id: 2, method: 'thread/start', params: {
          cwd: home, model, modelProvider: 'workbench', baseInstructions: instructions,
          developerInstructions: 'Use only the dynamic functions provided by the workbench.',
          ephemeral: true, isolatedDynamicTools: true, allowProviderModelFallback: false,
          approvalPolicy: 'never', sandbox: 'read-only', environments: [], useSearchMcp: false,
          dynamicTools: tools.map(({ name, description, parameters }) =>
            ({ type: 'function', name, description, inputSchema: parameters, deferLoading: false })),
        } })
      } else if (id === 2) {
        if (!result.thread?.id || !result.thread.ephemeral || result.isolatedDynamicTools !== true ||
            result.model !== model || result.modelProvider !== 'workbench' ||
            result.approvalPolicy !== 'never' || result.sandbox?.type !== 'readOnly' ||
            result.sandbox.networkAccess) return unavailable()
        threadId = result.thread.id
        active = true
        send({ id: 3, method: 'turn/start', params: { threadId, environments: [],
          input: [{ type: 'text', text: input.at(-1).content }] } })
      } else if (id === 3) {
        if (!result.turn?.id) return unavailable()
        turnId = result.turn.id
        clearTimeout(deadline)
      }
      return
    }
    if (method === 'error') return unavailable()
    if (!active || params?.threadId !== threadId) return
    if (method === 'item/agentMessage/delta' && params.turnId === turnId) {
      if (typeof params.delta !== 'string' || !params.itemId) throw Error('BAD_AGENT_RESPONSE')
      const text = (visible && lastItem !== params.itemId ? '\n' : '') + params.delta
      if ((visible += text).length > 1024 * 1024)
        throw Error('BAD_AGENT_RESPONSE')
      lastItem = params.itemId
      if (text) publish(text)
    }
    if (method === 'turn/completed' && params.turn?.id === turnId) {
      if (params.turn.status !== 'completed' || params.turn.error) return unavailable()
      const answer = session.result()
      if (!visible) publish(answer.text)
      else if (visible !== answer.text) throw Error('BAD_AGENT_RESPONSE')
      finish(null, answer)
    }
  }

  try {
    signal.addEventListener('abort', abort, { once: true })
    root = await fs.realpath(tmpdir())
    home = await fs.mkdtemp(join(root, 'workbench-core-'))
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    server.on('error', unavailable)
    host = `127.0.0.1:${server.address().port}`
    await fs.writeFile(join(home, 'config.toml'), config(`http://${host}`), { mode: 0o600 })
    if (lifetime.aborted) throw Error('AGENT_CANCELLED')
    child = spawn(executable, ['app-server', '--stdio', '--strict-config', '--forced-login-method', 'api'], {
      cwd: home, env: environment(home, token), windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
    })
    closed = new Promise(resolve => child.once('close', resolve))
    child.on('error', unavailable).on('close', unavailable)
    child.stdin.on('error', unavailable)
    child.stdout.on('error', unavailable)
    lines = createInterface({ input: child.stdout })
    lines.on('line', line => {
      try { receive(line) } catch (error) { fail(error, 'BAD_AGENT_RESPONSE') }
    })
    deadline = setTimeout(unavailable, 20000)
    send({ id: 1, method: 'initialize', params: {
      clientInfo: { name: 'aittco_workbench', version: '1.0' }, capabilities: { experimentalApi: true },
    } })
    const { error, result } = await done
    if (error) throw error
    return result
  } catch (error) {
    throw safe(error, 'CODEX_UNAVAILABLE')
  } finally {
    controller.abort()
    signal.removeEventListener('abort', abort)
    clearTimeout(deadline)
    server.close()
    server.closeAllConnections()
    lines?.close()
    if (child) {
      child.stdin.end()
      const kill = setTimeout(() => child.kill('SIGKILL'), 500)
      await closed
      clearTimeout(kill)
    }
    await cleanup(home, root).catch(() => {})
  }
}
module.exports = { runCodex }
