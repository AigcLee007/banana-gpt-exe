import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { expect, it, onTestFinished, vi } from 'vitest'
const load = createRequire(import.meta.url)
const { createConnection } = load('../../../electron/workbench/connection.cjs')
const { workspaceStorage } = load('../../../electron/workbench/workspaceStorage.cjs')
const key = 'test-only-workbench-login'
const models = ['gpt-6-astra', 'claude-sonnet-5-6', 'gemini-4-neon', 'gpt-6.3-astra']
const headers = { 'content-type': 'text/event-stream' }
const stream = (...frames: object[]) => new Response(frames.map(f => `data: ${JSON.stringify(f)}\n\n`).join(''), { headers })
const usage = { input_tokens: 11, output_tokens: 4 }
const calculate = { operation: 'multiply', values: [6, 7] }
const plan = { steps: [{ step: '核对结果', status: 'in_progress' }] }
const receiptId = 'site-request-20261225-A'
const receiptDigest = createHash('sha256').update(receiptId).digest('hex').slice(0, 16)

function messages(name?: string, args = {}, start = usage) {
  const block = name ? { type: 'tool_use', id: `id-${name}`, name, input: {} } : { type: 'text', text: '答案 42' }
  return stream({ type: 'message_start', message: { role: 'assistant', content: [], usage: start } },
    { type: 'content_block_start', index: 0, content_block: block },
    ...(name ? [{ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(args) } }] : []),
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', usage, delta: { stop_reason: name ? 'tool_use' : 'end_turn' } },
    { type: 'message_stop' })
}
function gemini(name?: string, args = {}) {
  const parts = name ? [{ functionCall: { id: `id-${name}`, name, args }, thoughtSignature: 'hidden-signature' }]
    : [{ text: '答案 42' }]
  return stream({ candidates: [{ content: { parts }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 11, totalTokenCount: 15 } })
}

async function setup(preview = true, core?: object, verified?: object[]) {
  const db = new DatabaseSync(':memory:')
  onTestFinished(() => db.close())
  const store = () => workspaceStorage(db, {
    encryptString: (s: string) => Buffer.from(s).reverse(), decryptString: (b: Buffer) => Buffer.from(b).reverse().toString(),
  }, { origin: 'site', profileId: 'p' }, key)
  const current = { prompt: '请核算六乘七', answer: '', status: 'running', error: '' }
  const task = { id: 't', project: 'p', draft: '', turns: [current] }
  const data = { active: 't', projects: [{ id: 'p', name: 'P' }], tasks: [task, { ...task, id: 'b', turns: [] }] }
  store().write(data)
  const vault = { latest: () => ({ credentialRef: 'ref', persistent: true, mask: '****' }), resolve: () => key, workspace: store }
  const replies: Response[] = []
  const allowed = [...models, 'claude-unverified-id']
  const request = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith('/models')) return Response.json({ data: allowed.map(id => ({ id, protocol: 'untrusted' })) })
    return replies.shift() ?? new Response('', { status: 503 })
  })
  const confirmCharge = vi.fn(async () => true)
  const conn = createConnection({ vault, request, preview, core, verified, folder: { confirmCharge } })
  const { session } = conn.openWorkspace()
  const options = await conn.textOptions(session)
  const job = { accountId: options.accountId, localId: 'run', session, project: 'p', task: 't', model: models[1],
    mode: 'general', documents: false, resume: null, turn: 1 }
  const posts = () => request.mock.calls.filter(([, init]) => init.method === 'POST')
  return { conn, confirmCharge, job, options, data, replies, request, posts, allowed, store }
}
it('keeps preview routes out of release, requires a trusted protocol and isolates the Codex engine', async () => {
  const release = await setup(false)
  expect(release.options.models).toEqual([models[0]])
  await expect(release.conn.submitTask(release.job)).rejects.toThrow('MODEL_UNAVAILABLE')
  const { conn, job, options, posts } = await setup()
  expect(options.agents.map((r: {modelId: string}) => r.modelId)).toEqual([models[1], models[2]])
  expect(options.models).not.toContain('claude-unverified-id')
  for (const extra of [{ model: models[0] }, { task: 'b' }, { mode: 'codex' }, { tools: [] },
    { project: 'other' }, { accountId: 'other' }, { turn: 2 }, { documents: 'yes' }])
    await expect(conn.submitTask({ ...job, ...extra })).rejects.toThrow()
  expect(posts()).toHaveLength(0)
})

it('offers both additional GPT tools only with preview, matching account access and a working core', async () => {
  const core = { available: async () => true }
  const { conn, job, allowed } = await setup(true, core)
  allowed.push('gpt-6.1-sol')
  for (const id of ['gpt-6-astra', 'gpt-6.1-sol']) {
    expect((await conn.textOptions(job.session)).agents).toContainEqual({ modelId: id, mode: 'codex', preview: true })
    allowed.splice(allowed.indexOf(id), 1)
    expect((await conn.textOptions(job.session)).models).not.toContain(id)
  }
  const release = await setup(false, core)
  release.allowed.push('gpt-6.1-sol')
  expect((await release.conn.textOptions(release.job.session)).agents).toEqual([])
})

it('never uses the model menu availability check as authorization to start the core', async () => {
  const available = vi.fn(async () => true)
  const resolve = vi.fn(async () => { throw Error('CODEX_UNAVAILABLE') })
  const run = vi.fn()
  const { conn, job, options, posts } = await setup(true, { available, resolve, run })
  expect(options.agents.at(-1)).toMatchObject({ mode: 'codex' })
  expect(available).toHaveBeenCalledOnce()
  expect(resolve).not.toHaveBeenCalled()
  await expect(conn.submitTask({ ...job, mode: 'codex', model: models[3] })).rejects.toThrow('CODEX_UNAVAILABLE')
  expect(resolve).toHaveBeenCalledOnce()
  expect(run).not.toHaveBeenCalled()
  expect(posts()).toHaveLength(0)
})

it('allows a verified Codex-only model only through its engine and checks the core just once per menu', async () => {
  const routes = [models[0], models[3]].map(modelId => ({ modelId, displayName: modelId, protocol: 'responses',
    engines: ['codex'], capabilities: ['text', 'stream', 'tools'] }))
  const resolve = vi.fn(async () => 'verified')
  const run = vi.fn(async () => ({ text: '完成', toolCalls: 0 }))
  const { conn, job, options, posts } = await setup(false, { resolve, run }, routes)
  expect(options.options).toEqual(routes.map(({ modelId }) => ({
    modelId, displayName: modelId, protocol: 'responses', agentOnly: true,
  })))
  expect(resolve).toHaveBeenCalledOnce()
  await expect(conn.submitTask({ ...job, model: models[3], mode: 'chat' })).rejects.toThrow('MODEL_UNAVAILABLE')
  await expect(conn.submitAgentText({ accountId: job.accountId, localId: job.localId, model: models[3],
    input: [{ role: 'user', content: '不走普通对话' }] })).rejects.toThrow('BAD_REQUEST')
  expect(posts()).toHaveLength(0)
  await conn.submitTask({ ...job, model: models[3], mode: 'codex' })
  expect(run).toHaveBeenCalledOnce()
  const unavailable = await setup(false, { resolve: async () => { throw Error() } }, routes)
  expect(unavailable.options.models).toEqual([])
  const preview = await setup()
  expect(preview.options.options.at(-1)).toMatchObject({ modelId: models[3], coreUnavailable: true })
})

for (const [index, make] of [[1, messages], [2, gemini]] as const) {
  it(`retains bounded local request references for ${models[index]} without forwarding them on handoff`, async () => {
    const { conn, job, replies, posts, store } = await setup()
    job.model = models[index]
    const first = make('calculate', calculate)
    first.headers.set('x-oneapi-request-id', receiptId)
    first.headers.set('x-request-id', 'unrelated-second-id')
    replies.push(first, new Response('private error', { status: 503,
      headers: { 'x-request-id': key, 'set-cookie': 'sensitive-cookie' } }))
    const progress = vi.fn()
    await expect(conn.submitTask(job, undefined, progress)).rejects.toThrow('AGENT_SERVICE_UNAVAILABLE')
    const saved = store().checkpoint('p', 't')
    expect(saved.receipts).toEqual([
      { index: 1, at: expect.any(Number), model: job.model, http: 200, digest: receiptDigest, input: 11, output: 4 },
      { index: 2, at: expect.any(Number), model: job.model, http: 503 },
    ])
    expect(JSON.stringify([saved, progress.mock.calls])).not.toMatch(/site-request|unrelated-second|test-only-workbench-login|private error|sensitive-cookie/)
    const reply = messages()
    reply.headers.set('x-request-id', receiptId)
    replies.push(reply)
    await conn.submitTask({ ...job, resume: saved.id, model: models[1] })
    const again = store().checkpoint('p', 't')
    expect(again.receipts).toHaveLength(3)
    expect(again.receipts[2]).toMatchObject({ index: 3, digest: receiptDigest, model: models[1], input: 11, output: 4 })
    expect(JSON.stringify(posts())).not.toContain(receiptDigest)
  })
  it(`executes a real plan and arithmetic through ${models[index]}, with fresh authorization and recognized native results`, async () => {
    const { conn, job, replies, request, posts, store } = await setup()
    job.model = models[index]
    replies.push(make('update_plan', plan), make('calculate', calculate), make())
    const progress = vi.fn(), delta = vi.fn()
    const result = await conn.submitTask(job, delta, progress)
    expect(result).toMatchObject({ text: '答案 42', toolCalls: 2, inputTokens: 33, outputTokens: 12 })
    expect(delta).toHaveBeenCalledWith('答案 42')
    expect(request.mock.calls.slice(1).map(([, init]) => init.method)).toEqual(['GET', 'POST', 'GET', 'POST', 'GET', 'POST'])
    for (const [url, init] of request.mock.calls) {
      expect(new URL(url).origin).toBe('https://vip.aittco.com')
      expect(new Headers(init.headers).get('Authorization')).toBe(`Bearer ${key}`)
      expect(String(init.body)).not.toContain(key)
    }
    const final = JSON.parse(String(posts()[2][1].body))
    expect(final.system || final.systemInstruction).toBeTruthy()
    expect(JSON.stringify(final)).toContain(index === 1 ? 'tool_result' : 'functionResponse')
    expect(JSON.stringify(final)).toContain('42')
    expect(JSON.stringify(final)).not.toContain('read_document')
    const saved = store().checkpoint('p', 't')
    expect(saved).toMatchObject({ status: 'done', plan: plan.steps, requests: 3, model: job.model })
    expect(saved.activity).toHaveLength(2)
    expect(JSON.stringify([saved, progress.mock.calls])).not.toContain('hidden-signature')
    expect(JSON.stringify(progress.mock.calls)).not.toContain(key)
    await expect(conn.submitTask(job)).rejects.toThrow()
    expect(posts()).toHaveLength(3)
  })
}
it('pauses when access is withdrawn, restores after reopening, and resumes on another model only with a fresh explicit selection', async () => {
  const { conn, job, replies, allowed, posts } = await setup()
  job.model = models[2]
  replies.push(gemini('calculate', calculate))
  await expect(conn.submitTask(job, undefined, (state: { activity: unknown[] }) => {
    if (state.activity.length) allowed.splice(allowed.indexOf(models[2]), 1)
  })).rejects.toThrow('MODEL_UNAVAILABLE')
  const { session } = conn.openWorkspace()
  const progress = conn.taskProgress(session, 't')
  expect(progress).toMatchObject({ status: 'paused', model: models[2], requests: 1 })
  expect(progress.activity[0].detail).toContain('42')
  const { accountId } = await conn.textOptions(session)
  const next = { ...job, accountId, session, model: models[1], localId: 'next' }
  await expect(conn.submitTask(next)).rejects.toThrow()
  await expect(conn.submitTask({ ...next, resume: 'stale' })).rejects.toThrow()
  expect(posts()).toHaveLength(1)
  replies.push(messages())
  await conn.submitTask({ ...next, resume: progress.id })
  const body = String(posts()[1][1].body)
  expect(body).toContain('42')
  expect(body).not.toMatch(/hidden-signature|functionResponse|functionCall/)
  expect(conn.taskProgress(session, 't').previousModel).toBe(models[2])
})
it('stops after a failed POST and refuses concurrent sends and late work from a different task', async () => {
  const { conn, job, data, posts, replies, store } = await setup()
  await expect(conn.submitTask(job)).rejects.toThrow('AGENT_SERVICE_UNAVAILABLE')
  const resume = conn.taskProgress(job.session, 't').id
  expect(posts()).toHaveLength(1)
  replies.push(messages('calculate', calculate))
  const pending = conn.submitTask({ ...job, resume }, undefined, (p: {activity: unknown[]}) => {
    if (p.activity.length) conn.saveWorkspace(job.session, { ...data, active: 'b' })
  })
  await expect(conn.submitTask({ ...job, localId: 'dup', resume })).rejects.toThrow()
  await expect(pending).rejects.toThrow('AGENT_TASK_SWITCHED')
  expect(posts()).toHaveLength(2)
  expect(store().checkpoint('p', 't').status).not.toBe('done')
  expect(() => conn.taskProgress(job.session, 't')).toThrow()
})
it('uses the dedicated Codex host only with a verified resource and forwards only its own model via the site', async () => {
  const run = vi.fn(async ({ forward, signal, tools, model }) => {
    expect(tools.map((t: {name: string}) => t.name)).toContain('read_document')
    await forward({ model, stream: true, store: false, input: [] }, signal)
    return { text: '结果', toolCalls: 0, inputTokens: 3, outputTokens: 4 }
  })
  const core = { resolve: vi.fn(async () => 'verified'), run }
  const { conn, job, options, replies, posts } = await setup(true, core)
  expect(options.agents).toContainEqual(expect.objectContaining({ modelId: models[3], mode: 'codex' }))
  const response = stream({})
  response.headers.set('x-request-id', receiptId)
  replies.push(response)
  await conn.submitTask({ ...job, model: models[3], mode: 'codex', documents: true })
  expect(run).toHaveBeenCalledOnce()
  expect(JSON.stringify(run.mock.calls)).not.toContain(key)
  expect(posts()[0][0]).toBe('https://vip.aittco.com/v1/responses')
  const ref = new Headers(posts()[0][1].headers).get('x-workbench-request-id')
  expect(ref).toBe(conn.taskProgress(job.session, job.task).id + '_1')
  expect(String(posts()[0][1].body)).not.toContain(ref)
  expect(conn.taskProgress(job.session, job.task).receipts[0]).toMatchObject({ digest: receiptDigest, http: 200 })
})

it('keeps plain chat running across task switches, without tools or permission to access project data', async () => {
  const { conn, job, data, posts, replies } = await setup()
  const plain = { ...job, mode: 'chat' }
  await expect(conn.submitTask({ ...plain, documents: true })).rejects.toThrow()
  replies.push(messages())
  const result = await conn.submitTask(plain, undefined, (state: { requests: number }) => {
    if (state.requests === 1) conn.saveWorkspace(job.session, { ...data, active: 'b' })
  })
  expect(result.text).toBe('答案 42')
  expect(posts()).toHaveLength(1)
  expect(JSON.parse(String(posts()[0][1].body))).not.toHaveProperty('tools')
})

it('cancels an unfinished stream, retains the safe partial answer and drops the document grant on manual resume', async () => {
  const { conn, job, replies, posts } = await setup()
  replies.push(new Response(new ReadableStream({ start(c) {
    const frames = [{ type: 'message_start', message: { role: 'assistant', content: [], usage } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '进行到第二步' } }]
    c.enqueue(new TextEncoder().encode(frames.map(f => `data: ${JSON.stringify(f)}\n\n`).join('')))
  } }), { headers }))
  await expect(conn.submitTask({ ...job, documents: true }, () => conn.cancelAgentText(job.localId)))
    .rejects.toThrow('AGENT_CANCELLED')
  const saved = conn.taskProgress(job.session, job.task)
  expect(saved).toMatchObject({ status: 'paused', requests: 1, documents: true })
  expect(saved).not.toHaveProperty('partial')
  expect(posts()).toHaveLength(1)
  replies.push(gemini())
  await conn.submitTask({ ...job, model: models[2], resume: saved.id })
  const body = String(posts()[1][1].body)
  expect(body).toContain('进行到第二步')
  expect(body).not.toContain('read_document')
})

it('counts cached input without cutting off useful Claude work', async () => {
  const { conn, job, replies, posts } = await setup()
  const measured = { ...usage, cache_read_input_tokens: 65536 }
  replies.push(messages('calculate', calculate, measured), messages())
  await conn.submitTask(job)
  expect(conn.taskProgress(job.session, job.task)).toMatchObject({
    status: 'done', inputTokens: 65558, outputTokens: 8,
  })
  expect(posts()).toHaveLength(2)
})

it('reserves before sending, pauses before a second paid request, and carries spend through resume', async () => {
  const { conn, job, replies, posts } = await setup()
  const budget = { limit: 100000, input: 1, output: 10 }
  const cached = { ...usage, cache_read_input_tokens: 99000 }
  replies.push(messages('calculate', calculate, cached))
  await expect(conn.submitTask({ ...job, budget })).rejects.toThrow('AGENT_BUDGET')
  const state = conn.taskProgress(job.session, job.task)
  expect(posts()).toHaveLength(1)
  expect(state.budget).toMatchObject({ held: 0, spent: 99051 })
  expect(state.status).toBe('paused')
  replies.push(messages())
  await conn.submitTask({ ...job, resume: state.id, budget: { ...budget, limit: 300000 } })
  expect(posts()).toHaveLength(2)
  expect(conn.taskProgress(job.session, job.task).budget.spent).toBe(99102)
})

it('pauses before executing when provider usage is missing and never replays automatically', async () => {
  const { conn, job, replies, posts } = await setup()
  replies.push(stream({ candidates: [{ content: { parts: [{ functionCall: { name: 'calculate', args: calculate } }] },
    finishReason: 'STOP' }] }))
  await expect(conn.submitTask({ ...job, model: models[2] })).rejects.toThrow('TOOL_USAGE_UNKNOWN')
  expect(conn.taskProgress(job.session, job.task)).toMatchObject({ status: 'paused', activity: [] })
  expect(posts()).toHaveLength(1)
})

it('preserves useful text and accumulated counts across a second interruption with no new output', async () => {
  const { conn, job, replies, posts, store } = await setup()
  replies.push(messages('calculate', calculate), stream(
    { type: 'message_start', message: { role: 'assistant', content: [], usage } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '第一版已核对' } },
  ))
  await expect(conn.submitTask(job)).rejects.toThrow('AGENT_INCOMPLETE')
  const first = conn.taskProgress(job.session, job.task)
  expect(first).toMatchObject({ requests: 2, inputTokens: 11, outputTokens: 4 })
  expect(store().checkpoint('p', 't').partial).toBe('第一版已核对')
  await expect(conn.submitTask({ ...job, resume: first.id })).rejects.toThrow('AGENT_SERVICE_UNAVAILABLE')
  const second = conn.taskProgress(job.session, job.task)
  expect(second).toMatchObject({ requests: 1, priorRequests: 2, priorTokens: 15 })
  expect(store().checkpoint('p', 't').partial).toBe('第一版已核对')
  replies.push(gemini())
  await conn.submitTask({ ...job, resume: second.id, model: models[2] })
  expect(String(posts().at(-1)![1].body)).toContain('第一版已核对')
  expect(conn.taskProgress(job.session, job.task)).toMatchObject({ requests: 1, priorRequests: 3, priorTokens: 15 })
  expect(store().checkpoint('p', 't')).not.toHaveProperty('partial')
})

it('persists an early streaming checkpoint and blocks updates until an interrupted task has shut down', async () => {
  const { conn, job, replies, store } = await setup()
  expect(conn.hasActiveTasks()).toBe(false)
  replies.push(stream({ type: 'message_start', message: { role: 'assistant', content: [], usage } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '未提交给渲染进程的部分结果' } }))
  const observations: unknown[] = []
  await expect(conn.submitTask(job, () => {
    observations.push(conn.hasActiveTasks(), store().checkpoint('p', 't').partial)
    conn.invalidate('navigation')
  })).rejects.toThrow('AGENT_INTERRUPTED')
  expect(observations).toEqual([true, '未提交给渲染进程的部分结果'])
  expect(conn.hasActiveTasks()).toBe(false)
  const { session, data } = conn.openWorkspace()
  expect(data.tasks[0].turns[0]).toMatchObject({ status: 'running', answer: '未提交给渲染进程的部分结果' })
  expect(conn.taskProgress(session, 't')).toMatchObject({ status: 'paused', requests: 1 })
})

it('restores a long interrupted answer to the reader without sending its entire contents on resumption', async () => {
  const { conn, job, replies, posts } = await setup()
  const part = '初步核对' + '茶'.repeat(3800) + '中间段原文' + '茶'.repeat(3200) + '还差最后一项'
  replies.push(stream({ type: 'message_start', message: { role: 'assistant', content: [], usage } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: part } }))
  await expect(conn.submitTask(job)).rejects.toThrow('AGENT_INCOMPLETE')
  const { session, data } = conn.openWorkspace()
  expect(data.tasks[0].turns[0].answer).toBe(part)
  const { accountId } = await conn.textOptions(session)
  const state = conn.taskProgress(session, 't')
  expect(state).not.toHaveProperty('partial')
  replies.push(gemini())
  await conn.submitTask({ ...job, session, accountId, resume: state.id, model: models[2] })
  expect(String(posts().at(-1)![1].body)).toContain('还差最后一项')
  expect(String(posts().at(-1)![1].body)).not.toContain('中间段原文')
})

it('resumes from the newer visible reply if the renderer saved more of the same stream', async () => {
  const { conn, job, data, replies, posts } = await setup()
  const text = '已核对'
  replies.push(stream({ type: 'message_start', message: { role: 'assistant', content: [], usage } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '第二项共八份' } }))
  await expect(conn.submitTask(job, (chunk: string) => {
    data.tasks[0].turns[0].answer += chunk
    conn.saveWorkspace(job.session, data)
    if (chunk !== text) conn.invalidate('navigation')
  })).rejects.toThrow('AGENT_INTERRUPTED')
  const { session, data: restored } = conn.openWorkspace()
  expect(restored.tasks[0].turns[0].answer).toBe('已核对第二项共八份')
  const { accountId } = await conn.textOptions(session)
  const state = conn.taskProgress(session, 't')
  replies.push(gemini())
  await conn.submitTask({ ...job, session, accountId, resume: state.id, model: models[2] })
  expect(String(posts().at(-1)![1].body)).toContain('已核对第二项共八份')
})

it('accepts only explicit supported GPT effort on task submissions', async () => {
  const { conn, job, posts, replies } = await setup()
  await expect(conn.submitTask({ ...job, effort: 'medium' })).rejects.toThrow('BAD_REQUEST')
  const chat = { ...job, model: models[0], mode: 'chat' }
  await expect(conn.submitTask({ ...chat, effort: 'unbounded' })).rejects.toThrow('BAD_REQUEST')
  expect(posts()).toHaveLength(0)
  replies.push(Response.json({ output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '已完成' }] }] }))
  await conn.submitTask({ ...chat, effort: 'high' })
  expect(JSON.parse(String(posts()[0][1].body)).reasoning).toEqual({ effort: 'high' })
})

it('locks an unresolved bill across double clicks and preserves the checkpoint on cancellation', async () => {
  const { conn, job, posts, confirmCharge, replies, store } = await setup()
  await expect(conn.submitTask(job)).rejects.toThrow('AGENT_SERVICE_UNAVAILABLE')
  const before = store().checkpoint('p', 't')
  const next = { ...job, resume: before.id }
  let finish!: (ok: boolean) => void
  confirmCharge.mockImplementationOnce(() => new Promise<boolean>(resolve => { finish = resolve }))
  const pending = conn.submitTask(next)
  await expect(conn.submitTask(next)).rejects.toThrow('STALE_PROFILE')
  finish(false)
  await expect(pending).rejects.toThrow('CHARGE_NOT_CONFIRMED')
  expect(store().checkpoint('p', 't')).toEqual(before)
  expect(posts()).toHaveLength(1)
  replies.push(messages())
  await conn.submitTask(next)
  expect(posts()).toHaveLength(2)
  expect(confirmCharge).toHaveBeenCalledTimes(2)
})
