// node --test scripts/workbench/codex-host.integration.mjs
// Runs the pinned native binary against in-memory Responses streams. No account or gateway.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import binary from '../../electron/workbench/coreBinary.cjs'

const require = createRequire(import.meta.url)
const executable = await binary.resolveCore(binary.coreDirectory())
const tools = [{ name: 'lookup', description: 'Find a fixture by its number.',
  parameters: { type: 'object', properties: { index: { type: 'integer' } }, required: ['index'],
    additionalProperties: false } }]
const job = {
  executable, model: 'gpt-6.3-astra', tools, instructions: '只可使用本轮工作台函数。',
  input: [{ role: 'user', content: '上一问' }, { role: 'assistant', content: '上一答' }, { role: 'user', content: '这次查第 2 项' }],
}
const call = { id: 'fc_123', type: 'function_call', name: 'lookup', call_id: 'call_123',
  status: 'completed', arguments: '{"index":2}' }
const answer = { id: 'msg_456', type: 'message', role: 'assistant', status: 'completed',
  content: [{ type: 'output_text', text: '已找到', annotations: [] }] }
function stream(item, id = 'resp_123') {
  const data = { id, object: 'response', model: job.model, created_at: 1234 }
  const frames = [
    { type: 'response.created', response: { ...data, status: 'in_progress', output: [] } },
    { type: 'response.output_item.added', output_index: 0, item:
      { ...item, status: 'in_progress', ...(item.type === 'message' ? { content: [] } : { arguments: '' }) } },
    ...(item.type === 'message' ? ['已', '找到'].map(delta => ({
      type: 'response.output_text.delta', output_index: 0, item_id: item.id, content_index: 0, delta,
    })) : [{ type: 'response.function_call_arguments.delta', item_id: item.id,
      output_index: 0, delta: item.arguments }]),
    { type: 'response.output_item.done', output_index: 0, item },
    { type: 'response.completed', response: { ...data, status: 'completed', output: [item],
      usage: { input_tokens: 15, output_tokens: 7, total_tokens: 22,
        input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } } } },
  ]
  return new Response(frames.map((frame, sequence_number) =>
    `event: ${frame.type}\ndata: ${JSON.stringify({ ...frame, sequence_number })}\n\n`).join(''),
  { headers: { 'Content-Type': 'text/event-stream' } })
}
function events(...frames) {
  return new Response(frames.map(frame => `data: ${JSON.stringify(frame)}\n\n`).join(''),
    { headers: { 'Content-Type': 'text/event-stream' } })
}
const completed = (...output) => ({ type: 'response.completed', response: { status: 'completed', output,
  usage: { input_tokens: 11, output_tokens: 4 } } })
function run(options) {
  const { runCodex } = require('../../electron/workbench/codex.cjs')
  return runCodex({ ...job, signal: AbortSignal.timeout(25000), execute: async () => ({}), ...options })
}

test('isolated app-server calls the registered dynamic function once, forwards output and streams visible text', async () => {
  const bodies = [], deltas = [], calls = []
  const result = await run({
    forward: async body => {
      bodies.push(body)
      return bodies.length === 1 ? stream(call) : stream(answer, 'resp_456')
    },
    execute: async (arg, signal) => {
      calls.push([arg, signal.aborted])
      return { title: '本机测试条目' }
    },
    publish: delta => deltas.push(delta),
  })
  assert.equal(bodies.length, 2)
  for (const body of bodies) {
    assert.equal(body.model, job.model)
    assert.equal(body.stream, true)
    assert.equal(body.store, false)
    assert.equal(body.instructions, job.instructions)
    assert.deepEqual(body.tools.map(tool => [tool.type, tool.name]), [['function', 'lookup']])
    assert.deepEqual(body.input.slice(0, 3), job.input)
    assert.doesNotMatch(JSON.stringify(body), /environment_context|CODEX_HOME|workbench-core-|127\.0\.0\.1|shell_command/)
  }
  assert.deepEqual(calls, [[{ id: 'call_123', name: 'lookup', args: { index: 2 } }, false]])
  const output = bodies[1].input.find(item => item.type === 'function_call_output')
  assert.equal(output.call_id, 'call_123')
  assert.match(JSON.stringify(output.output), /本机测试条目/)
  assert.deepEqual(result, { text: '已找到', inputTokens: 30, outputTokens: 14, toolCalls: 1 })
  assert.equal(deltas.join(''), result.text)
})

test('the native app-server cannot invoke unregistered commands, files or network tools', async t => {
  for (const name of ['exec_command', 'read_file', 'apply_patch', 'web_search']) {
    await t.test(name, async () => {
      let attempts = 0, executed = 0
      await assert.rejects(run({
        forward: async () => { attempts++; return stream({ ...call, name }) },
        execute: async () => { executed++; return {} },
      }), /^Error: BAD_TOOL_ARGUMENTS$/)
      assert.equal(attempts, 1)
      assert.equal(executed, 0)
    })
  }
})

test('one 503 terminates the native turn without retry or error body disclosure', async () => {
  let attempts = 0
  await assert.rejects(run({
    forward: async () => { attempts++; return new Response('private details', { status: 503 }) },
  }), /^Error: AGENT_SERVICE_UNAVAILABLE$/)
  assert.equal(attempts, 1)
})

test('interrupted native calls never run before a completion event and never cause a second POST', async () => {
  for (const [response, reason] of [
    [events({ type: 'response.output_item.done', item: call }), 'AGENT_INCOMPLETE'],
    [events({ type: 'response.incomplete' }), 'AGENT_INCOMPLETE'],
    [events(completed({ ...call, arguments: '{"i":' })), 'BAD_TOOL_ARGUMENTS'],
    [events(completed(call, call)), 'BAD_AGENT_RESPONSE'],
    [new Response('', { status: 429 }), 'RATE_LIMITED'],
    [new Response('', { status: 502 }), 'AGENT_GATEWAY_ERROR'],
  ]) {
    let attempts = 0, executed = 0
    await assert.rejects(run({
      forward: async () => { attempts++; return response },
      execute: async () => { executed++; return {} },
    }), new RegExp(`^Error: ${reason}$`))
    assert.equal(attempts, 1)
    assert.equal(executed, 0)
  }
})

test('checkpoint failure after billing prevents tool dispatch and preserves the main-process error', async () => {
  let attempts = 0, executed = 0
  await assert.rejects(run({
    forward: async () => { attempts++; return stream(call) },
    onUsage: () => { throw Error('CHECKPOINT_FAILED') },
    execute: async () => { executed++; return {} },
  }), /^Error: CHECKPOINT_FAILED$/)
  assert.equal(attempts, 1)
  assert.equal(executed, 0)
})

test('stop interrupts an in-flight native turn and cancels forwarding even without a reply', async () => {
  const stop = new AbortController()
  let forwarded, attempts = 0
  await assert.rejects(run({
    signal: AbortSignal.any([stop.signal, AbortSignal.timeout(25000)]),
    forward: async (_, signal) => {
      attempts++
      forwarded = signal
      stop.abort()
      return new Promise(() => {})
    },
  }), /^Error: AGENT_CANCELLED$/)
  assert.equal(attempts, 1)
  assert.ok(forwarded.aborted)
})

test('uses the workbench plan and calculation tools from the actual task registry', async () => {
  const { instructions, createTaskTools } = require('../../electron/workbench/taskTools.cjs')
  const activity = [], bodies = [], bills = [], deltas = []
  const task = createTaskTools({ turns: [], record: event => activity.push(event) })
  const step = { step: '计算', status: 'in_progress' }
  const frames = [
    completed({ ...call, name: 'update_plan', call_id: 'plan_1', arguments: JSON.stringify({ steps: [step] }) }),
    completed({ ...call, name: 'calculate', call_id: 'calc_1', arguments: '{"operation":"multiply","values":[6,7]}' },
      { ...call, name: 'inspect_text', call_id: 'text_1', arguments: '{"text":"查资料"}' }),
    completed(answer),
  ]
  const result = await run({
    ...task, instructions, onUsage: bill => bills.push(bill), publish: text => deltas.push(text),
    forward: async body => { bodies.push(body); return events(frames.shift()) },
  })
  assert.deepEqual(bills, [{ inputTokens: 11, outputTokens: 4 }, { inputTokens: 22, outputTokens: 8 },
    { inputTokens: 33, outputTokens: 12 }])
  assert.equal(activity.length, 3)
  assert.deepEqual(activity[0].plan, [step])
  assert.equal(bodies.length, 3)
  const calls = bodies[2].input.filter(x => x.type === 'function_call_output')
  assert.equal(calls.length, 3)
  assert.equal(JSON.parse(calls.find(x => x.call_id === 'calc_1').output).result, 42)
  assert.deepEqual(result, { text: '已找到', inputTokens: 33, outputTokens: 12, toolCalls: 3 })
  assert.equal(deltas.join(''), result.text)
})

test('can cancel after the first visible text while the stream remains open', async () => {
  const stop = new AbortController()
  let cancelled = false, text = '', attempts = 0
  const data = { type: 'response.output_text.delta', delta: '第一段' }
  await assert.rejects(run({
    signal: AbortSignal.any([stop.signal, AbortSignal.timeout(8000)]),
    publish: delta => { text += delta; stop.abort() },
    forward: async () => {
      attempts++
      return new Response(new ReadableStream({
        start(controller) { controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(data)}\n\n`)) },
        cancel() { cancelled = true },
      }), { headers: { 'Content-Type': 'text/event-stream' } })
    },
  }), /^Error: AGENT_CANCELLED$/)
  assert.equal(text, data.delta)
  assert.ok(cancelled)
  assert.equal(attempts, 1)
})

test('credential checks run before text reaches the CLI or callers, including a split echo', async () => {
  let text = '', attempts = 0
  const secret = 'offline-example-key'
  await assert.rejects(run({
    assertSafe: value => { if (value.includes(secret)) throw Error('BAD_AGENT_RESPONSE') },
    holdSuffix: value => value.endsWith('offline-') ? 'offline-'.length : 0,
    publish: delta => { text += delta },
    forward: async () => {
      attempts++
      return events(...['offline-', 'example-key'].map(delta => ({ type: 'response.output_text.delta', delta })),
        completed({ ...answer, content: [{ type: 'output_text', text: secret }] }))
    },
  }), /^Error: BAD_AGENT_RESPONSE$/)
  assert.equal(text, '')
  assert.equal(attempts, 1)
})

test('preserves message boundaries and embedded newlines over a native function round', async () => {
  const reasoning = { type: 'reasoning', id: 'rs_test', summary: [{ text: 'private' }], encrypted_content: 'opaque' }
  const deltas = [], bodies = [], responses = [completed(reasoning,
    { ...answer, phase: 'commentary', content: [{ type: 'output_text', text: '第\n一步' }] }, call),
    completed(answer)]
  const result = await run({
    publish: text => deltas.push(text),
    forward: async body => { bodies.push(body); return events(responses.shift()) },
  })
  assert.equal(result.text, '第\n一步\n已找到')
  assert.equal(deltas.join(''), result.text)
  assert.deepEqual(bodies[1].input.slice(-4, -2), [
    { type: 'reasoning', encrypted_content: 'opaque', summary: [] },
    { role: 'assistant', content: '第\n一步', phase: 'commentary' },
  ])
  assert.doesNotMatch(JSON.stringify([deltas, result]), /private|opaque/)
})

test('the real task runner rechecks access, pauses on revocation and only resumes from an explicit checkpoint', async t => {
  const { createConnection } = require('../../electron/workbench/connection.cjs')
  const { runCodex } = require('../../electron/workbench/codex.cjs')
  const { workspaceStorage } = require('../../electron/workbench/workspaceStorage.cjs')
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const key = 'workbench-fixture-login'
  const store = () => workspaceStorage(db, {
    encryptString: s => Buffer.from(s).reverse(), decryptString: b => Buffer.from(b).reverse().toString(),
  }, { origin: 'test', profileId: 'p' }, key)
  const vault = { latest: () => ({ credentialRef: 'ref', persistent: true, mask: '****' }), resolve: () => key,
    workspace: store }
  const turn = { prompt: '请核算六乘七', answer: '', status: 'running', error: '' }
  store().write({ active: 't', projects: [{ id: 'p', name: 'P' }],
    tasks: [{ id: 't', project: 'p', draft: '', turns: [turn] }] })
  const steps = [{ step: '核算', status: 'in_progress' }]
  const frames = [
    completed({ ...call, name: 'update_plan', call_id: 'plan_1', arguments: JSON.stringify({ steps }) }),
    completed({ ...call, name: 'calculate', call_id: 'calc_1', arguments: '{"operation":"multiply","values":[6,7]}' }),
    completed({ ...answer, content: [{ type: 'output_text', text: '答案 42' }] }),
  ]
  const methods = [], posts = [], states = []
  let authorized = true
  const request = async (url, init) => {
    assert.equal(new Headers(init.headers).get('Authorization'), `Bearer ${key}`)
    methods.push(init.method)
    if (init.method === 'GET') {
      assert.equal(url, 'https://vip.aittco.com/v1/models')
      return Response.json({ data: authorized ? [{ id: job.model }] : [] })
    }
    assert.equal(url, 'https://vip.aittco.com/v1/responses')
    assert.ok(!init.body.includes(key))
    posts.push(JSON.parse(init.body))
    return events(frames.shift())
  }
  const conn = createConnection({ vault, request, preview: true, core: { resolve: async () => executable, run: runCodex } })
  async function open(localId) {
    const { session } = conn.openWorkspace()
    const { accountId, agents } = await conn.textOptions(session)
    assert.ok(agents.some(x => x.modelId === job.model && x.mode === 'codex'))
    return { session, accountId, localId, task: 't', project: 'p', turn: 1, model: job.model,
      mode: 'codex', documents: false, resume: null }
  }
  const initial = await open('first')
  await assert.rejects(conn.submitTask(initial, undefined, state => {
    states.push(state)
    if (state.activity.length === 2) authorized = false
  }), /^Error: MODEL_UNAVAILABLE$/)
  assert.deepEqual(methods, ['GET', 'GET', 'POST', 'GET', 'POST', 'GET'])
  assert.equal(posts.length, 2)
  assert.ok(posts[1].input.some(x => x.type === 'function_call_output' && x.call_id === 'plan_1'))
  assert.ok(posts.every(body => body.model === job.model && !body.tools.some(tool => tool.name === 'read_document')))
  authorized = true
  const next = await open('next')
  const paused = conn.taskProgress(next.session, 't')
  assert.equal(paused.status, 'paused')
  assert.equal(paused.requests, 2)
  assert.deepEqual([paused.inputTokens, paused.outputTokens], [22, 8])
  assert.deepEqual(paused.plan, steps)
  assert.match(paused.activity[1].detail, /42/)
  assert.ok(!JSON.stringify(states).includes(key))
  await assert.rejects(conn.submitTask(next), /^Error: TASK_CHANGED$/)
  await assert.rejects(conn.submitTask({ ...next, resume: 'stale' }), /^Error: TASK_CHANGED$/)
  assert.equal(posts.length, 2)
  const result = await conn.submitTask({ ...next, resume: paused.id })
  assert.equal(result.text, '答案 42')
  assert.equal(posts.length, 3)
  assert.deepEqual(methods.slice(6), ['GET', 'GET', 'POST'])
  assert.match(JSON.stringify(posts[2].input), /42/)
  assert.doesNotMatch(JSON.stringify(posts[2].input), /function_call|plan_1|calc_1/)
  const saved = store().checkpoint('p', 't')
  assert.equal(saved.status, 'done')
  assert.equal(saved.completed, result.text)
  assert.deepEqual(saved.activity, paused.activity)
  await assert.rejects(conn.submitTask({ ...next, resume: paused.id }), /^Error: TASK_CHANGED$/)
  assert.equal(posts.length, 3)
})

test('native core continues beyond 32 calls, compacting complete exchanges before forwarding', async () => {
  const state = { activity: [], plan: [] }
  const flow = require('../../electron/workbench/continuity.cjs').continuity(state)
  let count = 0
  const result = await run({
    flow,
    signal: AbortSignal.timeout(90000),
    forward: async body => {
      assert.ok(Buffer.byteLength(JSON.stringify(body)) < 160000)
      count++
      if (count === 42) return stream(answer, 'resp_done')
      return stream({ ...call, id: 'fc_' + count, call_id: 'call_' + count,
        arguments: JSON.stringify({ index: count }) }, 'resp_' + count)
    },
    execute: async action => {
      const value = { text: 'result-' + action.args.index + 'x'.repeat(6000) }
      flow.record(action, value)
      return value
    },
  })
  assert.equal(result.toolCalls, 41)
  assert.equal(result.text, '已找到')
  assert.ok(state.compactions >= 2)
})

const windowsHost = { skip: process.platform !== 'win32' || process.arch !== 'x64' }
async function hostFixture(t, prompt, respond) {
  const { createConnection } = require('../../electron/workbench/connection.cjs')
  const { runCodex } = require('../../electron/workbench/codex.cjs')
  const { workspaceStorage } = require('../../electron/workbench/workspaceStorage.cjs')
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const key = 'workbench-fixture-login'
  const store = () => workspaceStorage(db, {
    encryptString: s => Buffer.from(s).reverse(), decryptString: b => Buffer.from(b).reverse().toString(),
  }, { origin: 'test', profileId: 'p' }, key)
  const vault = { latest: () => ({ credentialRef: 'ref', persistent: true, mask: '****' }), resolve: () => key,
    workspace: store }
  const turn = { prompt, answer: '', status: 'running', error: '' }
  store().write({ active: 't', projects: [{ id: 'p', name: 'P' }],
    tasks: [{ id: 't', project: 'p', draft: '', turns: [turn] }] })
  const fs = require('node:fs')
  const path = require('node:path')
  const parent = path.join(fs.realpathSync.native(process.cwd()), 'output/workbench')
  fs.mkdirSync(parent, { recursive: true })
  const base = fs.mkdtempSync(path.join(parent, 'native-host-'))
  const root = path.join(base, 'project')
  fs.mkdirSync(root)
  t.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 3 }))
  fs.mkdirSync(path.join(base, 'profile'))
  const folder = { userData: path.join(base, 'profile'), confirmPolicy: async () => true, confirmCharge: async () => true,
    dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [root] }) } }
  const posts = []
  const request = async (_, init) => {
    if (init.method === 'GET') return Response.json({ data: [{ id: job.model }] })
    posts.push(JSON.parse(init.body))
    const reply = respond(posts.at(-1), posts.length)
    return reply instanceof Response ? reply : events(reply)
  }
  const conn = createConnection({ vault, request, folder, preview: true,
    core: { resolve: async () => executable, run: runCodex } })
  const { session } = conn.openWorkspace()
  const { accountId } = await conn.textOptions(session)
  const { selection } = await conn.chooseProject(session, 't')
  const frame = { windowId: 1, current: () => true }
  const token = await conn.codePolicy(session, 't', { policy: 'host', selection, accountId, model: job.model }, frame)
  const revoke = () => conn.codePolicy(session, 't', { revoke: token }, frame)
  const approvals = [], published = []
  const submit = (resume = null) => conn.submitTask({ session, accountId, localId: resume ? 'next' : 'first', task: 't', project: 'p', turn: 1,
    model: job.model, mode: 'codex', documents: false, resume, code: { selection, access: 'edit', token } },
    text => published.push(text), ({ approval }) => {
      if (!approval) return
      approvals.push(approval)
      const { runId, approvalId } = approval
      conn.codeDecision(session, 't', { runId, approvalId, decision: 'decline' }, frame)
    }, frame)
  return { root, submit, approvals, posts, published, token, revoke, progress: () => conn.taskProgress(session, 't'), review: () => conn.codeView(session, 't', { kind: 'review', selection }) }
}

test('native Codex returns a real project command result only under host consent', windowsHost, async t => {
  const frames = [completed({ ...call, name: 'project_command', arguments: JSON.stringify({
    action: 'run', program: 'node', args: ['--version'], port: 0,
  }) }), completed(answer)]
  const { submit, posts, token, revoke } = await hostFixture(t, '检查本地 Node 版本', () => frames.shift())
  try {
    await submit()
    assert.ok(posts[0].tools.some(tool => tool.name === 'project_command'))
    const result = posts[1].input.find(item => item.type === 'function_call_output')
    assert.match(JSON.stringify(result.output), /v[0-9]+[.][0-9]+[.][0-9]+/)
    assert.ok(!JSON.stringify(posts).includes(token))
  } finally { await revoke() }
})

// Script only the model decisions. The host, failed child, file versions, edits,
// rebuild, output readback and encrypted review all use the production path.
test('a failed build check can drive two versioned edits and a clean recheck', windowsHost, async t => {
  const fs = require('node:fs')
  const path = require('node:path')
  const run = file => ['project_command', { program: 'node', action: 'run', port: 0, args: [file] }]
  const read = path => ['read_file', { path, offset: 0 }]
  const edit = (path, find, replace) => result => ['edit_file', { path, version: result.version, find, replace }]
  const steps = [run('build.js'), run('dist/verify.js'),
    read('core.js'), edit('core.js', 'a - b', 'a + b'),
    read('cli.js'), edit('cli.js', '3, 1', '3, 4'),
    run('build.js'), run('dist/verify.js')]
  const outputs = []
  const fixture = await hostFixture(t, '修复已有工程并重新验证构建结果', (post, n) => {
    const item = post.input.find(row => row.call_id === 'step_' + (n - 1) && row.type === 'function_call_output')
    const result = item && JSON.parse(item.output)
    if (item) outputs.push(result)
    const step = steps[n - 1]
    if (!step) return completed(answer)
    const [name, args] = typeof step === 'function' ? step(result) : step
    return completed({ ...call, id: 'fc_' + n, name, call_id: 'step_' + n, arguments: JSON.stringify(args) })
  })
  const file = name => path.join(fixture.root, name)
  fs.writeFileSync(file('package.json'), JSON.stringify({ type: 'commonjs' }))
  fs.writeFileSync(file('core.js'), 'module.exports = (a,b) => a - b')
  fs.writeFileSync(file('cli.js'), "module.exports = require('./core')(3, 1)")
  fs.writeFileSync(file('build.js'), [
    "const fs = require('node:fs')",
    "fs.mkdirSync('dist', { recursive: true })",
    "for (const f of ['cli.js','core.js','verify.js']) fs.copyFileSync(f, 'dist/' + f)",
  ].join('\n'))
  fs.writeFileSync(file('verify.js'), [
    "const value = require('./cli')",
    "console.log('built=' + value)",
    "if (value !== 7) process.exitCode = 1",
  ].join('\n'))
  try {
    await fixture.submit()
    assert.equal(outputs.length, steps.length)
    assert.equal(outputs[0].exitCode, 0, outputs[0].stderr)
    assert.equal(outputs[1].exitCode, 1)
    assert.match(outputs[1].stdout, /built=2/)
    assert.equal(outputs[3].applied, true)
    assert.equal(outputs[5].applied, true)
    assert.equal(outputs[6].exitCode, 0, outputs[6].stderr)
    assert.equal(outputs[7].exitCode, 0, outputs[7].stderr)
    assert.match(outputs[7].stdout, /built=7/)
    const review = await fixture.review()
    assert.deepEqual(review.commands.map(c => c.exitCode).sort(), [0, 0, 0, 1])
    for (const name of ['core.js', 'cli.js'])
      assert.deepEqual(fs.readFileSync(file('dist/' + name)), fs.readFileSync(file(name)))
  } finally { await fixture.revoke() }
})

for (const code of [0, 1]) test('native host prevents a repeated append after losing the next response, exit ' + code, windowsHost, async t => {
  const fs = require('node:fs')
  const { join } = require('node:path')
  const fixture = await hostFixture(t, '写入一次记录', (_, n) => {
    if (n === 2) throw new TypeError('offline')
    if (n === 4) return completed(answer)
    return completed({ ...call, id: 'fc_' + n, call_id: 'call_' + n, name: 'project_command',
      arguments: JSON.stringify({ action: 'run', program: 'node', args: ['append.cjs'], port: 0 }) })
  })
  fs.writeFileSync(join(fixture.root, 'append.cjs'), "require('node:fs').appendFileSync('counter.txt', 'x'); process.exitCode = " + code)
  try {
    await assert.rejects(fixture.submit(), /AGENT_RESULT_UNKNOWN/)
    const paused = fixture.progress()
    assert.equal(paused.status, 'paused')
    assert.equal((await fixture.review()).commands[0].exitCode, code)
    await fixture.submit(paused.id)
    assert.equal(fixture.approvals.length, code)
    if (code) assert.equal(fixture.approvals[0].prior.status, 'failed')
    else assert.equal(fixture.progress().skippedCommands, 1)
    assert.equal(fs.readFileSync(join(fixture.root, 'counter.txt'), 'utf8'), 'x')
    assert.equal((await fixture.review()).commands.length, 1)
  } finally { await fixture.revoke() }
})

if (process.env.WORKBENCH_LARGE_FIXTURE === '1') test('offline large workspace: recover across 1024 reads and a repeated append', windowsHost, async t => {
  const fs = require('node:fs')
  const { join } = require('node:path')
  const fixture = await hostFixture(t, '核对每批订单并仅记录一次基线', (_, n) => {
    if (n === 514) throw new TypeError('lost response')
    if (n === 1028) return completed(answer)
    const baseline = n === 513 || n === 515
    const page = n <= 512 ? n - 1 : n - 4
    return completed({ ...call, id: 'fc_' + n, call_id: 'step_' + n,
      name: baseline ? 'project_command' : 'read_file',
      arguments: JSON.stringify(baseline ? { action: 'run', program: 'node', args: ['baseline.js'], port: 0 }
        : { path: 'orders/' + page + '.json', offset: 0 }) })
  })
  try {
    const generated = join(fixture.root, 'fixture')
    require('node:child_process').execFileSync(process.execPath,
      ['scripts/workbench/large-project-fixture.mjs', 'create', generated], { windowsHide: true })
    for (const name of fs.readdirSync(generated)) fs.renameSync(join(generated, name), join(fixture.root, name))
    await assert.rejects(fixture.submit(), /AGENT_RESULT_UNKNOWN/)
    const paused = fixture.progress()
    assert.equal(paused.status, 'paused')
    assert.equal((await fixture.review()).commands[0].exitCode, 0)
    await fixture.submit(paused.id)
    assert.equal(fixture.progress().status, 'done')
    assert.equal(fixture.progress().skippedCommands, 1)
    assert.equal(fixture.posts.length, 1028)
    const maxBytes = Math.max(...fixture.posts.map(post => Buffer.byteLength(JSON.stringify(post))))
    const pages = new Set()
    for (const post of fixture.posts) for (const row of post.input) {
      if (row.type !== 'function_call_output') continue
      const item = JSON.parse(row.output)
      if (item.path && item.text) pages.add(item.path)
    }
    assert.equal(pages.size, 1024)
    assert.ok(maxBytes < 128 * 1024)
    assert.equal(fs.readFileSync(join(fixture.root, 'runs.txt'), 'utf8'), 'baseline\n')
    t.diagnostic(JSON.stringify({ pages: pages.size, maxBytes, compactions: fixture.progress().compactions }))
  } finally { await fixture.revoke() }
})

test('one host submission carries the plan through a real edit and test into a tool-free answer', windowsHost, async t => {
  const plan = status => ['update_plan', { steps: [{ step: '添加并验证测试', status }] }]
  const steps = [plan('in_progress'),
    ['edit_file', { path: 'sum.test.cjs', version: 'new', find: '', replace: "require('node:test')('sum', () => require('node:assert').equal(1 + 1, 2))" }],
    ['project_command', { action: 'run', program: 'node', args: ['--test', 'sum.test.cjs'], port: 0 }],
    plan('completed')]
  const fixture = await hostFixture(t, '添加并运行测试', (_, n) => {
    if (n > steps.length) return completed(answer)
    const [name, args] = steps[n - 1]
    return completed({ ...call, id: 'fc_' + n, name, call_id: 'plan_' + n, arguments: JSON.stringify(args) })
  })
  try {
    await fixture.submit()
    assert.equal(fixture.posts.length, 5)
    assert.ok(fixture.posts[3].tools.length)
    assert.match(JSON.stringify(fixture.posts[3].input), /exit0/)
    assert.equal(fixture.posts[4].tools, undefined)
    assert.equal(fixture.progress().work.phase, 'finish')
    assert.equal(fixture.progress().workMemory, undefined)
    assert.equal(fixture.approvals.length, 0)
  } finally { await fixture.revoke() }
})

test('gateway quota rejection pauses the native task with the original receipt and no retry', windowsHost, async t => {
  const fixture = await hostFixture(t, '检查本地项目', () => Response.json({
    error: { code: 'pre_consume_token_quota_failed', message: 'private gateway details' },
  }, { status: 403 }))
  try {
    await assert.rejects(fixture.submit(), /^Error: QUOTA_HOLD_FAILED$/)
    assert.equal(fixture.posts.length, 1)
    const state = fixture.progress()
    assert.equal(state.status, 'paused')
    assert.equal(state.receipts.at(-1).http, 403)
    assert.doesNotMatch(JSON.stringify(state), /private gateway details/)
  } finally { await fixture.revoke() }
})

test('documentation write returns prior verification evidence without pretending the new file was tested', windowsHost, async t => {
  const steps = [
    ['project_command', { action: 'run', program: 'node', args: ['--test', 'test.cjs'], port: 0 }],
    ['edit_file', { path: 'README.md', version: 'new', find: '', replace: 'Run node --test test.cjs' }],
    ['project_command', { action: 'run', program: 'node', args: ['--test', 'test.cjs'], port: 0 }],
  ]
  const fixture = await hostFixture(t, '编写使用说明并按要求复验', (_, n) => {
    if (n > steps.length) return completed(answer)
    const [name, args] = steps[n - 1]
    return completed({ ...call, id: 'fc_' + n, name, call_id: 'doc_' + n, arguments: JSON.stringify(args) })
  })
  try {
    require('node:fs').writeFileSync(require('node:path').join(fixture.root, 'test.cjs'), "require('node:test')('ok', () => {})")
    await fixture.submit()
    const output = n => JSON.parse(fixture.posts[n].input.find(item =>
      item.type === 'function_call_output' && item.call_id === 'doc_' + n).output)
    assert.deepEqual(output(2).documentReview.previousExitZero, ['test'])
    assert.equal(output(2).documentReview.checkedAfterWrite, false)
    assert.equal(output(3).exitCode, 0)
    assert.equal((await fixture.review()).commands.length, 2)
  } finally { await fixture.revoke() }
})

test('mixed reads and plan revisions retain a usable search target through compaction', windowsHost, async t => {
  const fs = require('node:fs'), path = require('node:path')
  const plan = ['update_plan', { steps: [{ step: '修正返回值', status: 'in_progress' }] }]
  const read = offset => ['read_file', { path: 'large.js', offset }]
  const steps = [plan, ['search_project', { query: 'return 41' }], read(0), read(8000), plan,
    read(0), ['list_project', { folder: '', offset: 0 }], read(8000)]
  const fixture = await hostFixture(t, '把结果修成 42', (post, n) => {
    let step = steps[n - 1]
    if (n === steps.length + 1) {
      assert.match(post.instructions, /多次重复查阅/)
      const data = post.input[0].content
      const { editContext: [hit] } = JSON.parse(data.slice(data.indexOf('{')))
      assert.match(hit.context, /return 41/)
      step = ['edit_file', { path: hit.path, version: hit.version, find: 'return 41', replace: 'return 42' }]
    }
    if (!step) return completed(answer)
    const [name, args] = step
    return completed({ ...call, id: 'fc_' + n, name, call_id: 'mixed_' + n, arguments: JSON.stringify(args) })
  })
  const file = path.join(fixture.root, 'large.js')
  fs.writeFileSync(file, '// example\n'.repeat(1600) + 'function value() { return 41 }')
  try {
    await fixture.submit()
    assert.ok(fixture.progress().compactions > 0)
    assert.match(fs.readFileSync(file, 'utf8'), /return 42/)
    assert.doesNotMatch(JSON.stringify(fixture.posts.at(-1).input[0]), /editContext/)
  } finally { await fixture.revoke() }
})

test('plan rollback after actual npm checks reports pending work without auto-completing it', windowsHost, async t => {
  const run = args => ['project_command', { action: 'run', program: 'npm', args, port: 0 }]
  const todo = { step: '补充说明', status: 'in_progress' }
  const steps = [
    ['edit_file', { path: 'sum.test.cjs', version: 'new', find: '', replace: "require('node:test')('addition', () => require('node:assert').equal(1 + 1, 2))" }],
    run(['test']), run(['run', 'build']),
    ['update_plan', { steps: [{ step: '测试', status: 'completed' }, todo] }],
    ['update_plan', { steps: [{ step: '检查项目', status: 'in_progress' }] }],
    ['read_file', { path: 'package.json', offset: 0 }],
    ['git_diff', { path: '' }],
  ]
  const fixture = await hostFixture(t, '编写测试并构建，补充说明', (_, n) => {
    if (n > steps.length) return completed(answer)
    const [name, args] = steps[n - 1]
    return completed({ ...call, id: 'fc_' + n, name, call_id: 'review_' + n, arguments: JSON.stringify(args) })
  })
  require('node:fs').writeFileSync(require('node:path').join(fixture.root, 'package.json'), JSON.stringify({
    scripts: { test: 'node --test sum.test.cjs', build: 'node --check sum.test.cjs' },
  }))
  try {
    await fixture.submit()
    const post = fixture.posts.at(-1)
    const result = JSON.parse(fixture.posts[5].input.find(item => item.type === 'function_call_output' && item.call_id === 'review_5').output)
    assert.equal(fixture.posts.length, 8)
    assert.match(post.instructions, /原样保留/)
    assert.equal(result.saved, false)
    assert.deepEqual(fixture.progress().plan.at(-1), todo)
    assert.deepEqual(result.delivery, { exitZero: ['test', 'build'], files: ['sum.test.cjs'], previousPending: [todo.step] })
    assert.ok(post.tools.some(t => t.name === 'edit_file'))
    assert.match(post.instructions, /测试和构建/)
  } finally { await fixture.revoke() }
})

for (const interrupted of [false, true]) test(`verified edits survive replanning and documentation before ${interrupted ? 'quota pause' : 'delivery'}`, windowsHost, async t => {
  const fs = require('node:fs'), { join } = require('node:path')
  const plan = (status, review = 'normal') => ['update_plan', { review, steps: [
    { step: '编写测试并构建', status: 'completed' }, { step: '说明验证范围', status },
  ] }]
  const edit = (path, replace) => ['edit_file', { path, version: 'new', find: '', replace }]
  const run = args => ['project_command', { action: 'run', program: 'npm', args, port: 0 }]
  const steps = [edit('sum.test.cjs', "require('node:test')('sum', () => require('node:assert').equal(1 + 1, 2))"),
    run(['test']), run(['run', 'build']), plan('in_progress'),
    ['update_plan', { steps: [{ step: '重新读源码', status: 'in_progress' }] }],
    plan('completed'), edit('README.md', 'npm test and npm run build ran before this document.'), plan('completed', 'docs_only')]
  const fixture = await hostFixture(t, '编写测试，运行测试和构建，写 README.md 并汇报', (_, n) => {
    if (n > steps.length) return interrupted ? Response.json({ error: { code: 'pre_consume_token_quota_failed' } }, { status: 403 }) : completed(answer)
    const [name, args] = steps[n - 1]
    return completed({ ...call, id: 'fc_' + n, name, call_id: 'delivery_' + n, arguments: JSON.stringify(args) })
  })
  fs.writeFileSync(join(fixture.root, 'package.json'), JSON.stringify({
    scripts: { test: 'node --test sum.test.cjs', build: 'node --check sum.test.cjs' },
  }))
  try {
    if (interrupted) await assert.rejects(fixture.submit(), /QUOTA_HOLD_FAILED/)
    else await fixture.submit()
    assert.equal(fixture.posts.length, 9)
    assert.match(fixture.posts[5].input[0].content, /说明验证范围/)
    assert.ok(fixture.posts[6].tools.some(t => t.name === 'edit_file'))
    assert.match(fixture.posts[6].instructions, /README/)
    assert.equal(fixture.posts[8].tools, undefined)
    assert.match(fixture.posts[8].input[0].content, /beforeDocs/)
    assert.match(fs.readFileSync(join(fixture.root, 'README.md'), 'utf8'), /npm test/)
    assert.equal((await fixture.review()).commands.length, 2)
    assert.equal(fixture.progress().work.exits, 0)
    assert.equal(fixture.progress().status, interrupted ? 'paused' : 'done')
    if (interrupted) {
      assert.match(fixture.published.join(''), /sum.test.cjs.*README.md/s)
      assert.match(fixture.published.join(''), /文档修改前/)
      assert.equal(fixture.progress().receipts.at(-1).http, 403)
    }
  } finally { await fixture.revoke() }
})

test('native edits flag a missing field at the downstream projection before validation', windowsHost, async t => {
  const edits = [
    ['source.cjs', 'matches.push({ path, line, position, length, version, offsets })'],
    ['adapter.cjs', 'data.matches.map(({ path, line, position, offsets }) => ({ path, line, position, offset: offsets.at(-1) }))'],
  ]
  const fixture = await hostFixture(t, '检查项目搜索的跨模块字段传递', (_, n) => {
    if (n > edits.length) return completed(answer)
    const [path, replace] = edits[n - 1]
    return completed({ ...call, id: 'fc_' + n, name: 'edit_file', call_id: 'mapping_' + n,
      arguments: JSON.stringify({ path, version: 'new', find: '', replace }) })
  })
  try {
    await fixture.submit()
    const post = fixture.posts.at(-1)
    const output = post.input.find(item => item.type === 'function_call_output' && item.call_id === 'mapping_2')
    assert.deepEqual(JSON.parse(output.output).fieldReview, [
      { from: 'source.cjs', to: 'adapter.cjs', line: 1, collection: 'matches', missing: ['length'] },
    ])
    assert.match(post.instructions, /fieldReview/)
    assert.doesNotMatch(post.instructions, /adapter\.cjs/)
    assert.ok(post.tools.some(tool => tool.name === 'edit_file'))
  } finally { await fixture.revoke() }
})

test('failed README read survives plan churn and docs-only checks cannot reset completed work', windowsHost, async t => {
  const plan = (first, last, review = 'normal') => ['update_plan', { review, steps: [
    { step: '验证', status: first }, { step: '说明', status: last },
  ] }]
  const run = args => ['project_command', { action: 'run', program: 'npm', args, port: 0 }]
  const edit = (path, replace) => ['edit_file', { path, version: 'new', find: '', replace }]
  const steps = [edit('check.cjs', 'console.log(42)'), run(['test']), run(['run', 'build']),
    plan('completed', 'in_progress'), ['read_file', { path: 'README.md', offset: 0 }],
    plan('completed', 'in_progress'), edit('README.md', 'Tests and build passed before this edit.'),
    plan('in_progress', 'pending'), plan('completed', 'completed', 'docs_only'),
    edit('USAGE.md', 'Run npm test.'), plan('completed', 'completed', 'docs_only')]
  const fixture = await hostFixture(t, '验证并写 README.md 和 USAGE.md', (_, n) => {
    if (n > steps.length) return completed(answer)
    const [name, args] = steps[n - 1]
    return completed({ ...call, id: 'fc_' + n, name, call_id: 'docs_' + n, arguments: JSON.stringify(args) })
  })
  const fs = require('node:fs'), { join } = require('node:path')
  fs.writeFileSync(join(fixture.root, 'package.json'), JSON.stringify({
    scripts: { test: 'node --test check.cjs', build: 'node --check check.cjs' },
  }))
  try {
    await fixture.submit()
    assert.match(fixture.posts[6].instructions, /version=new/)
    assert.match(fixture.posts[6].input[0].content, /"path":"README.md","missing":true/)
    const rejected = fixture.posts[8].input.find(item => item.type === 'function_call_output' && item.call_id === 'docs_8')
    assert.equal(JSON.parse(rejected.output).saved, false)
    const incomplete = fixture.posts[9].input.find(item => item.type === 'function_call_output' && item.call_id === 'docs_9')
    assert.deepEqual(JSON.parse(incomplete.output).pendingDocs, [{ path: 'USAGE.md' }])
    assert.ok(fixture.posts[9].tools)
    assert.equal(fixture.posts[11].tools, undefined)
    assert.equal(fs.readFileSync(join(fixture.root, 'USAGE.md'), 'utf8'), 'Run npm test.')
    assert.equal((await fixture.review()).commands.length, 2)
    assert.match(fs.readFileSync(join(fixture.root, 'README.md'), 'utf8'), /Tests and build/)
  } finally { await fixture.revoke() }
})

test('verified host reads return one short version receipt and allow a full follow-up', windowsHost, async t => {
  const path = 'sample.js'
  const replace = '/*' + 'content'.repeat(300) + '*/'
  const run = args => ['project_command', { action: 'run', program: 'npm', args, port: 0 }]
  const read = ['read_file', { path, offset: 0 }]
  const steps = [['edit_file', { path, version: 'new', find: '', replace }],
    run(['test']), run(['run', 'build']), read, read]
  const fixture = await hostFixture(t, '写入后测试构建，核对内容', (_, n) => {
    if (n > steps.length) return completed(answer)
    const [name, args] = steps[n - 1]
    return completed({ ...call, id: 'fc_' + n, name, call_id: 'read_' + n, arguments: JSON.stringify(args) })
  })
  require('node:fs').writeFileSync(require('node:path').join(fixture.root, 'package.json'), JSON.stringify({
    scripts: { test: 'node --test sample.js', build: 'node --check sample.js' },
  }))
  try {
    await fixture.submit()
    const reply = n => JSON.parse(fixture.posts[n].input.find(item => item.call_id === 'read_' + n && item.type === 'function_call_output').output)
    assert.equal(reply(4).unchanged, true)
    assert.equal(reply(4).text, undefined)
    assert.equal(reply(4).version, reply(5).version)
    assert.equal(reply(5).text, replace)
  } finally { await fixture.revoke() }
})

// Reconstruct the observed post-build action order with synthetic files and
// fixed Responses frames. No gateway, real project tools and native core.
for (const search of [true, false]) test(`native handoff retains one plan through ${search ? 'search rollbacks' : 'report rereads'}`, windowsHost, async t => {
  const edit = (path, replace) => ['edit_file', { path, version: 'new', find: '', replace }]
  const run = args => ['project_command', { action: 'run', program: 'npm', args, port: 0 }]
  const plan = (status, review = 'normal') => ['update_plan', { review, steps: [
    { step: '实现与测试', status: 'completed' }, { step: '补齐使用说明', status },
  ] }]
  const read = path => ['read_file', { path, offset: 0 }]
  const rollback = ['update_plan', { steps: [{ step: '重新梳理项目', status: 'in_progress' }] }]
  const diff = ['git_diff', { path: '' }]
  const probe = ['search_project', { query: 'addition' }]
  const steps = [
    edit('check.cjs', "require('node:test')('addition', () => require('node:assert').equal(2 + 3, 5))"),
    run(['test']), run(['run', 'build']), plan('in_progress'),
    ...(search ? [read('README.md'), diff, read('check.cjs'), plan('in_progress'), rollback, diff, probe, rollback, diff, rollback]
      : [read('check.cjs'), read('check.cjs'), diff]),
    edit('README.md', 'Run npm test and npm run build.'),
    ...(search ? [plan('in_progress', 'reopen'), diff, read('README.md'), rollback, read('README.md')] : []),
    plan('completed', 'docs_only'),
  ]
  const fixture = await hostFixture(t, '测试，构建并交付 README.md', (post, n) => {
    if (n > steps.length) return completed(answer)
    const [name, args] = steps[n - 1]
    return completed({ ...call, id: 'fc_' + n, name, call_id: 'sequence_' + n, arguments: JSON.stringify(args) })
  })
  const fs = require('node:fs'), { join } = require('node:path')
  fs.writeFileSync(join(fixture.root, 'package.json'), JSON.stringify({
    scripts: { test: 'node --test check.cjs', build: 'node --check check.cjs' },
  }))
  try {
    await fixture.submit()
    assert.match(fixture.posts[3].input[0].content, /"path":"README.md","missing":true/)
    assert.match(fixture.posts[3].instructions, /version=new/)
    const saved = fixture.posts[4]
    assert.equal(fixture.posts.length, steps.length + 1)
    assert.equal(saved.tools.some(tool => tool.name.endsWith('_history')), false)
    assert.equal(JSON.stringify(saved.input).split('补齐使用说明').length, 2)
    assert.doesNotMatch(saved.input[0].content, /"delivery":/)
    // Either record the missing prerequisite and reopen inspection, or
    // deliver the requested file directly. Both paths keep the normal ACL.
    assert.deepEqual(fixture.posts[7].tools.map(t => t.name).sort(), ['edit_file', 'update_plan'])
    assert.match(fixture.posts[7].instructions, /下一步恢复/)
    const decision = steps.findIndex(([name, args]) => name === 'edit_file' && args.path === 'README.md') + 1
    const offered = fixture.posts[decision].tools
    assert.deepEqual(offered.map(t => t.name), ['update_plan'])
    assert.deepEqual(offered[0].parameters.properties.review.enum, ['docs_only', 'reopen'])
    assert.ok(offered[0].parameters.required.includes('review'))
    if (search) {
      assert.ok(fixture.posts[8].tools.some(t => t.name === 'git_diff'))
      assert.ok(fixture.posts[decision + 1].tools.some(t => t.name === 'git_diff'))
      assert.ok(fixture.posts[decision + 1].tools.find(t => t.name === 'update_plan').parameters.properties.review.enum.includes('normal'))
      assert.match(fixture.posts[12].instructions, /停止重新规划/)
      assert.match(fixture.posts[13].instructions, /停止重新规划/)
      assert.match(fixture.posts[13].input[0].content, /补齐使用说明/)
    }
    assert.match(fixture.posts.at(-2).instructions, /review=docs_only/)
    assert.match(fixture.posts.at(-1).input[0].content, /beforeDocs/)
    assert.equal(fixture.posts.at(-1).tools, undefined)
    assert.equal(fixture.progress().work.phase, 'finish')
    assert.equal((await fixture.review()).commands.length, 2)
    assert.match(fs.readFileSync(join(fixture.root, 'README.md'), 'utf8'), /npm run build/)
  } finally { await fixture.revoke() }
})
