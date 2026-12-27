import { createRequire } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import { projectFixture } from './projectFixture'

const load = createRequire(import.meta.url)
const { createConnection } = load('../../../electron/workbench/connection.cjs')
const { workspaceStorage } = load('../../../electron/workbench/workspaceStorage.cjs')
const win = process.platform === 'win32' && process.arch === 'x64'
const key = 'fixture-local-site-key'
const models = ['claude-sonnet-5-6', 'gemini-4-neon']
const stream = (...frames: object[]) => new Response(frames.map(f => `data: ${JSON.stringify(f)}\n\n`).join(''),
  { headers: { 'content-type': 'text/event-stream' } })
const usage = { input_tokens: 7, output_tokens: 3 }

function reply(model: string, name?: string, args = {}) {
  const id = crypto.randomUUID()
  if (model === models[1]) return stream({ candidates: [{ content: { parts: name
    ? [{ functionCall: { id, name, args }, thoughtSignature: 'signed' }] : [{ text: '完成' }] }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 7, totalTokenCount: 10 } })
  return stream({ type: 'message_start', message: { role: 'assistant', content: [], usage } },
    { type: 'content_block_start', index: 0, content_block: name ? { type: 'tool_use', id, name, input: {} }
      : { type: 'text', text: '完成' } },
    ...(name ? [{ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(args) } }] : []),
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', usage, delta: { stop_reason: name ? 'tool_use' : 'end_turn' } }, { type: 'message_stop' })
}

const before = '// user edit\nexports.sum = (a,b) => a - b\n'
const path = 'sum.js'
const command = { program: 'node', args: ['--test'] }
const proposal = { path: 'fix.js', version: 'new', find: '', replace: 'module.exports = 5' }
type Pending = { runId:string; approvalId:string; kind:string; diff?:string; args?:string[] }
async function setup(model = models[0], confirmPolicy = vi.fn(async (_options: object) => true)) {
  const base = projectFixture('code-session-')
  const root = join(base, 'sample')
  mkdirSync(root)
  mkdirSync(join(base, 'state'))
  writeFileSync(join(root, path), before)
  writeFileSync(join(root, 'sum.test.js'), "require('node:assert/strict').equal(require('./sum').sum(2,3),5)\n")
  writeFileSync(join(root, '.env'), key)
  const db = new DatabaseSync(':memory:')
  onTestFinished(() => { db.close(); rmSync(base, { recursive: true, force: true }) })
  const store = () => workspaceStorage(db, { encryptString: (s: string) => Buffer.from(s).reverse(),
    decryptString: (s: Buffer) => Buffer.from(s).reverse().toString() }, { origin: 'site', profileId: 'id' }, key)
  const task = { id: 't', project: 'p', draft: '', turns: [{ prompt: '修复测试', answer: '', status: 'running', error: '' }] }
  const data = { active: 't', projects: [{ id: 'p', name: 'P' }], tasks: [task, { ...task, id: 'b', turns: [] }] }
  store().write(data)
  const vault = { latest: () => ({ credentialRef: 'ref', persistent: true, mask: '****' }), resolve: () => key, workspace: store }
  const steps: ((result: any) => Response)[] = []
  const bodies: string[] = []
  const allowed = [model]
  const request = async (url: string, init: RequestInit) => {
    if (url.endsWith('/models')) return Response.json({ data: allowed.map(id => ({ id })) })
    bodies.push(String(init.body))
    const body = JSON.parse(String(init.body))
    const block = body.messages?.at(-1).content?.[0]
    return steps.shift()?.(block?.type === 'tool_result' ? JSON.parse(block.content) :
      body.contents?.at(-1).parts[0]?.functionResponse?.response) ?? reply(model)
  }
  const confirmUndo = vi.fn(async (_options: object) => true)
  const folder = { confirmCharge: async () => true, dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [root] }) },
    userData: join(base, 'state'), confirmUndo, confirmPolicy }
  const conn = createConnection({ vault, request, preview: true, folder })
  const { session } = conn.openWorkspace()
  const { accountId } = await conn.textOptions(session)
  const selected = await conn.chooseProject(session, 't')
  const { selection } = selected
  const job = { session, task: 't', accountId, project: 'p', localId: 'run', turn: 1, model,
    mode: 'general', documents: false, resume: null, code: { selection, access: 'edit' } }
  const frame = { windowId: 7, current: vi.fn(() => true) }
  const view = (action: object) => conn.codeView(session, 't', { selection, ...action })
  const decide = (pending: Pending, decision = 'accept', windowId = 7) => conn.codeDecision(session, 't',
    { runId: pending.runId, approvalId: pending.approvalId, decision }, { ...frame, windowId })
  const submit = (onApproval: (p: Pending) => void, progress = vi.fn()) => conn.submitTask(job, undefined,
    (event: {approval?:Pending}) => { progress(event); if (event.approval) onApproval(event.approval) }, frame)
  const manual = (input: object, callback: (state: any) => void = () => {}) =>
    conn.runLocalCode(session, 't', { localId: crypto.randomUUID(), selection, ...input }, callback, frame)
  return { root, store, conn, steps, selected, session, frame, job, bodies, data, view, decide, submit, confirmUndo, allowed, manual }
}

it.runIf(win)('runs the local test, edit, retest and undo loop with one confirmation per action and no model', async () => {
  const { root, job, store, conn, view, decide, manual, bodies, session, frame, allowed } = await setup()
  allowed.length = 0
  writeFileSync(join(root, 'sum.test.js'), `require('node:test')('加法', () => require('node:assert/strict').equal(require('./sum').sum(2,3),5))\n`)
  const approvals: Pending[] = []
  const live: string[] = []
  const accept = ({ approval, liveCommand }: any) => {
    if (liveCommand?.stdout) live.push(liveCommand.stdout)
    if (approval) {
      expect(approval.local).toBe(true)
      approvals.push(approval)
      expect(decide(approval, 'accept', 10)).toBe(false)
      expect(decide(approval)).toBe(true)
      expect(decide(approval)).toBe(false)
    }
  }
  expect(await manual({ kind: 'test', path: '' }, accept)).toMatchObject({ failed: true, detail: expect.stringContaining('退出码 1') })
  const { version } = await view({ kind: 'read', path, offset: 0 })
  const text = before.replace('a - b', 'a + b')
  expect(await manual({ kind: 'edit', path, version, text }, accept)).toMatchObject({ failed: false })
  expect(readFileSync(join(root, path), 'utf8')).toBe(text)
  expect(await manual({ kind: 'test', path: 'sum.test.js' }, accept)).toMatchObject({ failed: false, detail: expect.stringContaining('退出码 0') })
  expect(approvals.map(item => item.kind)).toEqual(['command', 'edit', 'command'])
  expect(approvals[1].diff).toContain('+exports.sum')
  expect(live.length).toBeGreaterThan(0)
  const { changes, commands } = await view({ kind: 'review' })
  expect(changes).toMatchObject([{ local: true, path, status: 'ready' }])
  expect(commands).toMatchObject([{ local: true, exitCode: 0, tests: { passed: 1 } },
    { local: true, exitCode: 1, tests: { failed: 1, passed: 0 }, summary: expect.stringContaining('失败 1 项') }])
  expect(await conn.undoCode(session, 't', { selection: job.code.selection, runId: changes[0].runId, ids: [changes[0].id] }, frame))
    .toMatchObject([{ status: 'undone' }])
  expect(readFileSync(join(root, path), 'utf8')).toBe(before)
  expect(store().checkpoint('p', 't')).toBeFalsy()
  expect(bodies).toHaveLength(0)
}, 40000)

it.runIf(win)('validates manual operations before approval and preserves dirty files when refused or changed', async () => {
  const { root, view, decide, manual, bodies } = await setup()
  const { version } = await view({ kind: 'read', path, offset: 0 })
  const edit = { kind: 'edit', path, version, text: 'const x = 1\n' }
  const ask = vi.fn(({ approval }) => { if (approval) decide(approval, 'decline') })
  for (const invalid of [{ kind: 'script', path: '-e' }, { kind: 'check', path: '' }, { kind: 'test', path: '../test.js' },
    { ...edit, tool: 'shell' }, { ...edit, selection: crypto.randomUUID() }, { ...edit, path: '.env' },
    { ...edit, text: 'x'.repeat(8001) }, { ...edit, version: 'unknown' }]) {
    await expect(manual(invalid, ask)).rejects.toThrow()
  }
  expect(ask).not.toHaveBeenCalled()
  const partial = { ...edit, path: 'long.js' }
  for (const text of ['a'.repeat(8001), 'a\r\nb\nc\n']) {
    writeFileSync(join(root, partial.path), text)
    partial.version = (await view({ kind: 'read', path: partial.path, offset: 0 })).version
    await expect(manual(partial, ask)).rejects.toThrow('CODE_LOCAL_EDIT')
    expect(readFileSync(join(root, partial.path), 'utf8')).toBe(text)
  }
  expect(ask).not.toHaveBeenCalled()
  expect(await manual(edit, ask)).toMatchObject({ failed: true, detail: expect.stringContaining('拒绝') })
  expect(readFileSync(join(root, path), 'utf8')).toBe(before)
  expect(await manual(edit, ({ approval }) => {
    if (!approval) return
    writeFileSync(join(root, path), '后来保存的内容')
    decide(approval)
  })).toMatchObject({ failed: true, detail: expect.stringContaining('版本变化') })
  expect(readFileSync(join(root, path), 'utf8')).toBe('后来保存的内容')
  expect((await view({ kind: 'review' })).changes).toHaveLength(0)
  expect(bodies).toHaveLength(0)
}, 20000)

it.runIf(win)('blocks concurrent local and model jobs during approval, supports stop and invalidates late decisions', async () => {
  const { conn, root, session, frame, manual, job, decide, submit, bodies } = await setup()
  const localId = crypto.randomUUID()
  const request = { localId, selection: job.code.selection }
  const input = { ...request, kind: 'edit', path: 'new.js', version: 'new', text: 'new file' }
  let pending!: Pending
  const running = manual(input, ({ approval }) => { if (approval) pending = approval })
  await vi.waitFor(() => expect(pending).toBeDefined())
  expect(conn.hasActiveTasks()).toBe(true)
  await expect(manual(input)).rejects.toThrow()
  await expect(submit(vi.fn())).rejects.toThrow()
  expect(conn.stopLocalCode(session, 't', { ...request, localId: crypto.randomUUID() }, frame)).toBe(false)
  expect(conn.stopLocalCode(session, 't', request, frame)).toBe(true)
  await expect(running).rejects.toThrow('AGENT_CANCELLED')
  expect(conn.hasActiveTasks()).toBe(false)
  expect(decide(pending)).toBe(false)
  expect(existsSync(join(root, 'new.js'))).toBe(false)
  expect(bodies).toHaveLength(0)
}, 20000)

it('adds a bounded project overview to plain chat without tool calls or saving excerpts as conversation history', async () => {
  const { root, job, data, session, conn, frame, steps, bodies, store } = await setup('gpt-6-astra')
  writeFileSync(join(root, 'README.md'), '示例说明' + 'x'.repeat(40000) + '文末标志')
  writeFileSync(join(root, 'package.json'), '{"name":"demo-chat"}')
  writeFileSync(join(root, 'secrets.txt'), 'secret-only-fixture')
  writeFileSync(join(root, 'private.js'), 'irrelevant-implementation')
  const prompt = '读取项目内容，理解项目'
  data.tasks[0].turns[0].prompt = prompt
  conn.saveWorkspace(session, data)
  const chat = { ...job, mode: 'chat', code: { ...job.code, access: 'read' } }
  await expect(conn.submitTask({ ...chat, code: job.code }, undefined, undefined, frame)).rejects.toThrow('BAD_REQUEST')
  steps.push(() => Response.json({ output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '已阅读' }] }] }))
  await conn.submitTask(chat, undefined, undefined, frame)
  expect(bodies).toHaveLength(1)
  const body = JSON.parse(bodies[0])
  expect(body.tools).toBeUndefined()
  expect(body.input.at(-1).content).toContain(prompt)
  expect(bodies[0]).toContain('示例说明')
  expect(bodies[0]).toContain('demo-chat')
  expect(bodies[0]).not.toMatch(/文末标志|secret-only-fixture|irrelevant-implementation|\.env|fixture-local-site-key/)
  expect(bodies[0]).not.toContain(JSON.stringify(root).slice(1,-1))
  expect(Buffer.byteLength(bodies[0])).toBeLessThan(28000)
  const checkpoint = store().checkpoint('p', 't')
  expect(checkpoint.activity).toContainEqual(expect.objectContaining({ name: 'read_file', file: 'README.md' }))
  expect(JSON.stringify(checkpoint)).not.toContain('示例说明')
  expect(store().read().tasks[0].turns[0].prompt).toBe(prompt)
})

it.each(['读一下 sum.js', '你好', '不要读取项目文件，直接回答'])('uses the selected text model with the matching file scope for %s', async prompt => {
  const { root, job, data, session, conn, frame, steps, bodies } = await setup('gpt-6-astra')
  writeFileSync(join(root, 'README.md'), 'unrelated-manual')
  data.tasks[0].turns[0].prompt = prompt
  conn.saveWorkspace(session, data)
  steps.push(() => Response.json({ output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '已回复' }] }] }))
  await conn.submitTask({ ...job, mode: 'chat', code: { ...job.code, access: 'read' } }, undefined, undefined, frame)
  expect(bodies).toHaveLength(1)
  const body = JSON.parse(bodies[0])
  expect(body.tools).toBeUndefined()
  expect(body.model).toBe('gpt-6-astra')
  expect(bodies[0]).not.toContain('unrelated-manual')
  if (prompt === '读一下 sum.js') expect(bodies[0]).toContain('user edit')
  else expect(body.input).toEqual([{ role: 'user', content: prompt }])
})

it('keeps authorized editing tools when only external network access is excluded', async () => {
  const { conn, session, data, job, frame, bodies } = await setup()
  data.tasks[0].turns[0].prompt = '修复项目，只能在当前项目工作，不访问外网或上级目录，不安装任何依赖。'
  conn.saveWorkspace(session, data)
  await conn.submitTask(job, undefined, undefined, frame)
  expect(bodies[0]).toContain('edit_file')
  expect(bodies[0]).toContain('read_file')
})

it.each(['不要读取本地项目，先聊聊需求', '这轮不用看文件夹', 'Do not inspect the repo'])(
  'withholds project tools and excerpts for this request only when the user asks %s', async prompt => {
    const { conn, session, data, job, frame, bodies, root, store, view } = await setup()
    writeFileSync(join(root, 'README.md'), 'not-for-this-request')
    data.tasks[0].turns[0].prompt = prompt
    conn.saveWorkspace(session, data)
    await conn.submitTask({ ...job, code: { ...job.code, access: 'read' } }, undefined, undefined, frame)
    const body = JSON.parse(bodies[0])
    expect(body.tools.map((item: { name: string }) => item.name)).toContain('calculate')
    expect(bodies[0]).not.toMatch(/not-for-this-request|list_project|search_project|read_file|git_diff|run_command|edit_file/)
    expect(store().checkpoint('p', 't').code).toBeUndefined()
    expect((await view({ kind: 'read', path, offset: 0 })).text).toBe(before)
  })

it('blocks model access when project reading is paused while keeping local browsing available', async () => {
  const { conn, session, selected, frame, job, bodies } = await setup()
  const paused = await conn.setProjectReading(session, 't', { selection: selected.selection, enabled: false })
  expect((await conn.codeView(session, 't', { selection: paused.selection, kind: 'read', path, offset: 0 })).text).toBe(before)
  for (const access of ['read', 'edit']) {
    await expect(conn.submitTask({ ...job, code: { selection: paused.selection, access } }, undefined, undefined, frame))
      .rejects.toThrow('PROJECT_UNAVAILABLE')
  }
  expect(bodies).toHaveLength(0)
})

it('keeps browsing local, requires exact per-turn scope and excludes writes from read-only model requests', async () => {
  const { selected, session, root, conn, view, job, frame, bodies, steps } = await setup()
  expect(selected).toEqual({ label: 'sample', selection: expect.any(String), writable: expect.any(Boolean), terminal: expect.any(Boolean) })
  expect((await view({ kind: 'list', folder: '', offset: 0 })).entries).toHaveLength(2)
  expect((await view({ kind: 'read', path, offset: 0 })).text).toBe(before)
  expect((await view({ kind: 'search', query: 'user edit' })).matches).toHaveLength(1)
  expect((await view({ kind: 'review' })).git.status).toBe('none')
  for (const action of [{ kind: 'edit', ...proposal }, { kind: 'read', path: '.env', offset: 0 },
    { kind: 'review', selection: 'bad' }, { kind: 'read', path: '../x', offset: 0 }, { kind: 'review', command }])
    await expect(view(action)).rejects.toThrow()
  for (const extra of [{ code: { ...job.code, access: 'all' } }, { mode: 'chat' }, { code: { ...job.code, root } },
    { code: { ...job.code, selection: crypto.randomUUID() } }])
    await expect(conn.submitTask({ ...job, ...extra }, undefined, undefined, frame)).rejects.toThrow()
  expect(bodies).toEqual([])
  steps.push(() => reply(job.model, 'read_file', { path, offset: 0 }))
  await conn.submitTask({ ...job, code: { ...job.code, access: 'read' } }, undefined, undefined, frame)
  expect(bodies).toHaveLength(2)
  expect(bodies[1]).toContain('user edit')
  expect(bodies.join('')).not.toMatch(/edit_file|run_command|fixture-local-site-key|\.env/)
  expect(bodies[0]).toContain('仅限读取')
  expect(bodies[0]).toContain('避免重复读取')
  expect(bodies[0]).toContain('先用 list_project')
  expect(bodies[0]).toContain('用 read_file')
  expect(bodies[0]).toContain('实际读过的相对路径')
  expect(bodies.join('')).not.toContain(JSON.stringify(root).slice(1, -1))
  const fresh = await conn.chooseProject(session, 't')
  expect(fresh.selection).not.toEqual(selected.selection)
  await expect(view({ kind: 'review' })).rejects.toThrow()
})

it.runIf(win)('keeps secrets out of both live streams and local command history', async () => {
  const { root, job, steps, submit, decide, bodies, view } = await setup()
  writeFileSync(join(root, 'log.js'), `console.log(['fixture-local','site-key'].join('-'))
    setTimeout(() => console.error("public message"), 120)`)
  steps.push(() => reply(job.model, 'run_command', { program: 'node', args: ['log.js'] }))
  const progress = vi.fn()
  await submit(p => { decide(p) }, progress)
  expect(JSON.stringify(progress.mock.calls)).not.toContain(key)
  expect(bodies.join('')).not.toContain(key)
  expect((await view({ kind: 'review' })).commands[0]).toMatchObject({
    stdout: '[已隐藏敏感输出]', stderr: expect.stringContaining('public message'), exitCode: 0,
  })
}, 20000)

it.runIf(win)('explains model-only clipping without changing the full local output or its exit code', async () => {
  const { root, job, steps, submit, decide, view, store } = await setup()
  writeFileSync(join(root, 'log.js'), `console.log('start' + '"'.repeat(35000) + 'end')`)
  let response: any
  steps.push(() => reply(job.model, 'run_command', { program: 'node', args: ['log.js'] }),
    result => { response = result; return reply(job.model) })
  await submit(p => { decide(p) })
  expect(response).toMatchObject({ exitCode: 0, incomplete: true, truncated: true,
    summary: expect.stringContaining('模型收到的输出已截断') })
  expect(response.stdout).toMatch(/^start[\s\S]*…[\s\S]*end\s*$/)
  expect(Buffer.byteLength(JSON.stringify(response))).toBeLessThan(65536)
  expect(store().checkpoint('p', 't').activity.at(-1)).toMatchObject({ detail: expect.stringContaining('模型收到的输出已截断'), failed: true })
  const log = (await view({ kind: 'review' })).commands[0]
  expect(log).toMatchObject({ exitCode: 0, incomplete: false, truncated: false })
  expect(log.stdout).toContain('"'.repeat(35000))
}, 20000)

it.runIf(win).each(['some', 'none', 'skip'])('reports %s test coverage in the model response, activity and local journal', async coverage => {
  const { root, job, steps, submit, decide, view, store } = await setup()
  writeFileSync(join(root, path), before.replace('a - b', 'a + b'))
  if (coverage === 'skip') writeFileSync(join(root, 'sum.test.js'), "require('node:test').skip('待验证', () => {})\n")
  else writeFileSync(join(root, coverage === 'none' ? 'sum.test.js' : 'hidden.test.js'), Buffer.from([0xff, 0]))
  const copied = coverage === 'none' ? 1 : 2
  const expected = { files: copied, skipped: coverage === 'skip' ? 0 : 1 }
  const tests = { total: coverage === 'none' ? 0 : 1, passed: coverage === 'some' ? 1 : 0,
    skipped: coverage === 'skip' ? 1 : 0, failed: 0, cancelled: 0, todo: 0 }
  const progress = vi.fn()
  let response
  steps.push(() => reply(job.model, 'run_command', command), result => { response = result; return reply(job.model) })
  await submit(p => { expect(p).toMatchObject(expected); decide(p) }, progress)
  expect(response).toMatchObject({ ...expected, exitCode: 0, tests, incomplete: true })
  expect(progress.mock.calls.find(([state]) => state.liveCommand)?.[0].liveCommand).toMatchObject(expected)
  expect((await view({ kind: 'review' })).commands[0]).toMatchObject({ ...expected, exitCode: 0, tests, incomplete: true })
  const detail = store().checkpoint('p', 't').activity.at(-1).detail
  expect(detail).toContain(`复制 ${copied} 个文件`)
  expect(detail).toContain(coverage === 'none' ? '未发现测试' : coverage === 'skip' ? '跳过 1 项测试' : '跳过 1 个文件')
}, 30000)

it.runIf(win)('stops a command when its approved snapshot changes before execution', async () => {
  const { root, job, steps, submit, decide, view } = await setup()
  let response
  steps.push(() => reply(job.model, 'run_command', command), result => { response = result; return reply(job.model) })
  await submit(p => {
    writeFileSync(join(root, 'sum.test.js'), 'throw Error("new test")')
    decide(p)
  })
  expect(response).toMatchObject({ error: expect.stringContaining('版本变化') })
  expect((await view({ kind: 'review' })).commands).toEqual([])
})

it.runIf(win)('explains absent test targets before requesting approval or recording a running command', async () => {
  const { job, steps, submit, decide, view } = await setup()
  let response
  steps.push(() => reply(job.model, 'run_command', { program: 'node', args: ['--test', 'missing.test.js'] }),
    result => { response = result; return reply(job.model) })
  const approve = vi.fn((p: Pending) => { decide(p) })
  await submit(approve)
  expect(response).toMatchObject({ error: expect.stringContaining('未启动') })
  expect(approve).not.toHaveBeenCalled()
  expect((await view({ kind: 'review' })).commands).toEqual([])
})

it.runIf(win).each(models)('uses %s native tools for a failed test, reviewed repair, successful rerun and separately approved undo', async model => {
  const { conn, root, steps, submit, view, decide, selected, frame, bodies, session, store, confirmUndo } = await setup(model)
  const progress = vi.fn()
  const events: Pending[] = [], results: any[] = []
  const step = (name?: string, args?: object) => (r: any) => { if (r) results.push(r); return reply(model, name, args) }
  let version = ''
  steps.push(step('list_project', { folder: '', offset: 0 }), step('read_file', { path, offset: 0 }),
    r => { version = r.version; return step('read_file', { path: 'sum.test.js', offset: 0 })(r) },
    step('run_command', command), r => step('edit_file', { path, version, find: 'a - b', replace: 'a + b' })(r),
    step('run_command', command), step('git_diff', { path: '' }), step())
  const result = await submit(p => {
    events.push(p)
    expect(decide(p, 'accept', 8)).toBe(false)
    expect(decide(p)).toBe(true)
    expect(decide(p)).toBe(false)
  }, progress)
  expect(result).toMatchObject({ text: '完成', toolCalls: 7 })
  expect(results[3]).toMatchObject({ exitCode: 1, stdout: expect.stringContaining('sum.test.js') })
  expect(results[4]).toMatchObject({ path, applied: true })
  expect(results[5].exitCode).toBe(0)
  expect(events.map(e => e.kind)).toEqual(['command', 'edit', 'command'])
  expect(events[1].diff).toContain('+exports.sum')
  expect(progress.mock.calls.some(([s]) => s.liveCommand?.stdout)).toBe(true)
  const checkpoint = store().checkpoint('p', 't')
  expect(JSON.stringify(checkpoint)).not.toMatch(/approvalId|liveCommand|user edit|exports.sum|AssertionError/)
  expect(JSON.stringify(bodies)).not.toContain(key)
  expect(readFileSync(join(root, path), 'utf8')).toBe(before.replace('a - b', 'a + b'))
  const { changes, commands } = await view({ kind: 'review' })
  expect(commands.map((c: any) => c.exitCode)).toEqual([0, 1])
  const undo = { selection: selected.selection, runId: changes[0].runId, ids: [changes[0].id] }
  confirmUndo.mockResolvedValueOnce(false)
  expect(await conn.undoCode(session, 't', undo, frame)).toEqual([])
  expect(readFileSync(join(root, path), 'utf8')).toContain('a + b')
  expect(await conn.undoCode(session, 't', undo, frame)).toMatchObject([{ path, status: 'undone' }])
  expect(readFileSync(join(root, path), 'utf8')).toBe(before)
  await expect(conn.undoCode(session, 't', undo, frame)).rejects.toThrow()
  expect(confirmUndo).toHaveBeenCalledTimes(2)
}, 60000)

it.runIf(win)('never executes after rejection or retries the same action, and refuses stale approvals', async () => {
  const { steps, job, submit, decide, root, bodies } = await setup()
  const edit = () => reply(job.model, 'edit_file', proposal)
  steps.push(edit, edit)
  const approve = vi.fn((p: Pending) => expect(decide(p, 'decline')).toBe(true))
  await submit(approve)
  expect(approve).toHaveBeenCalledOnce()
  expect(bodies.at(-1)).toContain('拒绝')
  expect(existsSync(join(root, 'fix.js'))).toBe(false)
})

it.runIf(win)('respects stop after accepting an edit while the transaction helper is preparing', async () => {
  const { job, root, steps, submit, decide, conn, view, bodies } = await setup()
  steps.push(() => reply(job.model, 'edit_file', proposal))
  const result = submit(p => {
    expect(decide(p)).toBe(true)
    setImmediate(() => conn.cancelAgentText(job.localId))
  })
  await expect(result).rejects.toThrow()
  expect(existsSync(join(root, proposal.path))).toBe(false)
  expect((await view({ kind: 'review' })).changes).toHaveLength(0)
  expect(bodies).toHaveLength(1)
}, 20000)

it.runIf(win).each([false, true])('groups resumed edits while protecting intervening manual changes (%s)', async manual => {
  const { store, root, job, conn, steps, submit, decide, view, session, frame } = await setup()
  const file = join(root, path)
  const read = () => reply(job.model, 'read_file', { path, offset: 0 })
  const edit = (find: string, replace: string) => (r: {version:string}) =>
    reply(job.model, 'edit_file', { path, version: r.version, find, replace })
  steps.push(read, edit('a - b', 'a + b'), () => reply(job.model, 'edit_file', proposal))
  const approved: Pending[] = []
  await expect(submit(p => {
    approved.push(p)
    if (approved.length === 1) decide(p)
    else conn.cancelAgentText(job.localId)
  })).rejects.toThrow()
  const paused = conn.taskProgress(session, 't')
  expect(paused.status).toBe('paused')
  expect(paused).not.toHaveProperty('workMemory')
  expect(store().checkpoint('p', 't').workMemory).toMatchObject({ revision: 1, files: [path] })
  const mid = before.replace('a - b', 'a + b')
  expect(readFileSync(file, 'utf8')).toBe(mid)
  if (manual) writeFileSync(file, mid + '// 保留人工追加\n')
  steps.push(read, edit('a + b', 'Number(a) + b'), () => reply(job.model, 'edit_file', proposal))
  await conn.submitTask({ ...job, resume: paused.id }, undefined, (event: {approval?:Pending}) => {
    if (!event.approval) return
    expect(event.approval.runId).not.toEqual(paused.id)
    expect(decide(approved[1])).toBe(false)
    expect(decide(event.approval)).toBe(true)
  }, frame)
  expect(conn.taskProgress(session, 't').work.edits).toBe(3)
  const { changes } = await view({ kind: 'review' })
  const ready = changes.filter((c: { status:string }) => c.status === 'ready')
  expect(ready).toHaveLength(2)
  expect(changes).toHaveLength(manual ? 3 : 2)
  expect(ready.every((c: {runId:string}) => c.runId === paused.id)).toBe(true)
  const undo = { selection: job.code.selection, runId: paused.id, ids: ready.map((c: {id:string}) => c.id) }
  expect(await conn.undoCode(session, 't', undo, frame)).toMatchObject([{ status: 'undone' }, { status: 'undone' }])
  expect(readFileSync(file, 'utf8')).toBe(manual ? mid + '// 保留人工追加\n' : before)
  expect(existsSync(join(root, proposal.path))).toBe(false)
}, 40000)

it.runIf(win).each(['some', 'all', 'after', 'expired'])('rechecks %s conflicts even without an intervening refresh', async timing => {
  const { root, job, conn, steps, submit, decide, view, session, frame, confirmUndo } = await setup()
  const second = { ...proposal, path: 'other.js' }
  steps.push(() => reply(job.model, 'edit_file', proposal), () => reply(job.model, 'edit_file', second))
  await submit(p => { decide(p) })
  const { changes } = await view({ kind: 'review' })
  const undo = { selection: job.code.selection, runId: changes[0].runId, ids: changes.map((c: {id:string}) => c.id) }
  if (timing === 'some' || timing === 'all') writeFileSync(join(root, proposal.path), 'manual')
  if (timing === 'all') writeFileSync(join(root, second.path), 'second')
  if (timing === 'after') confirmUndo.mockImplementationOnce(async () => { writeFileSync(join(root, proposal.path), 'manual'); return true })
  if (timing === 'expired') confirmUndo.mockImplementationOnce(async () => {
    vi.spyOn(performance, 'now').mockReturnValueOnce(performance.now() + 61000)
    return true
  })
  onTestFinished(() => { vi.restoreAllMocks() })
  const result = await conn.undoCode(session, 't', undo, frame)
  if (timing === 'expired') {
    expect(result).toEqual([])
    expect(readFileSync(join(root, proposal.path), 'utf8')).toBe(proposal.replace)
    expect(readFileSync(join(root, second.path), 'utf8')).toBe(second.replace)
    return
  }
  expect(result).toMatchObject([{ path: second.path, status: timing === 'all' ? 'conflict' : 'undone' },
    { path: proposal.path, status: 'conflict' }])
  expect(readFileSync(join(root, proposal.path), 'utf8')).toBe('manual')
  if (timing === 'all') {
    expect(confirmUndo).not.toHaveBeenCalled()
    expect(readFileSync(join(root, second.path), 'utf8')).toBe('second')
  } else {
    expect(existsSync(join(root, second.path))).toBe(false)
    if (timing === 'some') expect(confirmUndo).toHaveBeenCalledWith(expect.objectContaining({
      files: [{ path: second.path, created: true }],
    }))
  }
}, 30000)

it.runIf(win).each(['scope', 'stop', 'task', 'account', 'model', 'window', 'file'])('invalidates pending effects on %s change', async reason => {
  const { steps, job, submit, decide, root, data, session, conn, frame, bodies, allowed } = await setup()
  steps.push(() => reply(job.model, 'edit_file', proposal))
  let pending: Pending | undefined
  const submitted = submit(p => {
    pending = p
    if (reason === 'scope') conn.releaseProject(session, 't')
    if (reason === 'stop') conn.cancelAgentText(job.localId)
    if (reason === 'task') conn.saveWorkspace(session, { ...data, active: 'b' })
    if (reason === 'account') conn.leaveWorkspace(session)
    if (reason === 'model') allowed.length = 0
    if (reason === 'window') frame.current.mockReturnValue(false)
    if (reason === 'file') writeFileSync(join(root, 'fix.js'), 'manual')
    if (['window', 'model', 'file'].includes(reason)) decide(p)
  })
  if (reason === 'file') await submitted
  else await expect(submitted).rejects.toThrow()
  expect(pending).toBeDefined()
  if (reason === 'file') expect(readFileSync(join(root, 'fix.js'), 'utf8')).toBe('manual')
  else {
    expect(existsSync(join(root, 'fix.js'))).toBe(false)
    expect(bodies).toHaveLength(1)
  }
}, 20000)

it.each(models)('answers the progress question directly from current project evidence with %s', async model => {
  const { root, conn, session, data, job, frame, bodies } = await setup(model)
  mkdirSync(join(root, 'docs'))
  writeFileSync(join(root, 'docs/workbench-progress.md'), 'P07 真机验证已完成')
  writeFileSync(join(root, 'README.md'), 'irrelevant-readme')
  data.tasks[0].turns[0].prompt = '帮我看看工作台开发进度'
  conn.saveWorkspace(session, data)
  const result = await conn.submitTask({ ...job, code: { ...job.code, access: 'read' } }, undefined, undefined, frame)
  expect(result.text).toBe('完成')
  expect(bodies).toHaveLength(1)
  expect(bodies[0]).toContain('P07 真机验证已完成')
  expect(bodies[0]).not.toContain('irrelevant-readme')
  expect(JSON.parse(bodies[0])).not.toHaveProperty('tools')
})

it('keeps exploration available after a large first read and retains the billed final response', async () => {
  const { conn, job, frame, steps, bodies, store } = await setup()
  const large = async (response: Response) => new Response((await response.text()).replaceAll(
    '"input_tokens":7', '"input_tokens":35000'), { headers: { 'content-type': 'text/event-stream' } })
  const read = await large(reply(job.model, 'read_file', { path, offset: 0 }))
  const answer = await large(reply(job.model))
  steps.push(() => read, () => answer)
  const result = await conn.submitTask({ ...job, code: { ...job.code, access: 'read' } }, undefined, undefined, frame)
  expect(result.text).toBe('完成')
  expect(bodies).toHaveLength(2)
  expect(bodies[1]).toContain('user edit')
  expect(JSON.parse(bodies[1])).toHaveProperty('tools')
  expect(store().checkpoint('p', 't')).toMatchObject({ status: 'done', inputTokens: 70000 })
})

it('detects an unchanged read loop and never executes a rejected final batch', async () => {
  const { conn, job, frame, steps, bodies, store } = await setup()
  const chunks: string[] = []
  for (let i = 0; i < 4; i++) steps.push(() => reply(job.model, 'read_file', { path, offset: 0 }))
  await expect(conn.submitTask({ ...job, code: { ...job.code, access: 'read' } },
    (text: string) => chunks.push(text), undefined, frame)).rejects.toThrow('TOOL_BUDGET')
  expect(bodies).toHaveLength(4)
  expect(JSON.parse(bodies[3])).not.toHaveProperty('tools')
  expect(chunks.join('')).toContain('user edit')
  expect(store().checkpoint('p', 't')).toMatchObject({ status: 'paused', requests: 4 })
  expect(store().checkpoint('p', 't').activity).toHaveLength(3)
})

it('continues through 45 distinct project reads and folds complete exchanges while keeping the user goal', async () => {
  const { conn, job, root, frame, steps, bodies, store } = await setup()
  for (let i = 0; i < 45; i++) {
    const file = 'part-' + i + '.md'
    writeFileSync(join(root, file), 'verified-' + i + '文'.repeat(2500))
    steps.push(() => reply(job.model, 'read_file', { path: file, offset: 0 }))
  }
  const result = await conn.submitTask({ ...job, code: { ...job.code, access: 'read' } }, undefined, undefined, frame)
  expect(result.toolCalls).toBe(45)
  expect(bodies).toHaveLength(46)
  expect(bodies.every(body => body.includes('修复测试') && Buffer.byteLength(body) < 200000)).toBe(true)
  expect(bodies.at(-1)).toContain('verified-44')
  expect(store().checkpoint('p', 't').compactions).toBeGreaterThan(1)
}, 30000)

it('reopens approved evidence on continuation, without storing source text or granting edits', async () => {
  const { conn, job, root, frame, steps, bodies, store } = await setup()
  const read = { ...job, code: { ...job.code, access: 'read' } }
  steps.push(() => reply(job.model, 'read_file', { path, offset: 0 }), () => new Response('', { status: 503 }))
  await expect(conn.submitTask(read, undefined, undefined, frame)).rejects.toThrow()
  const paused = store().checkpoint('p', 't')
  expect(JSON.stringify(paused)).not.toContain('user edit')
  expect(conn.taskProgress(job.session, job.task)).not.toHaveProperty('readRefs')
  writeFileSync(join(root, path), 'changed-on-disk')
  await conn.submitTask({ ...read, resume: paused.id }, undefined, undefined, frame)
  expect(bodies[2]).toContain('changed-on-disk')
  expect(bodies[2]).not.toContain('edit_file')
  expect(store().checkpoint('p', 't').restored).toBe(1)
})

it.runIf(win).each(['assist', 'full'])('uses %s only after consent and keeps command and write checks', async policy => {
  const confirm = vi.fn(async (_options: object) => true)
  const { root, conn, session, job, frame, steps, view, submit, decide, bodies } = await setup(models[0], confirm)
  const token = await conn.codePolicy(session, 't', {
    policy, selection: job.code.selection, accountId: job.accountId, model: job.model,
  }, frame)
  expect(confirm).toHaveBeenCalledOnce()
  Object.assign(job.code, { token })
  steps.push(() => reply(job.model, 'edit_file', { path: 'notes.md', version: 'new', find: '', replace: 'ok' }),
    () => reply(job.model, 'read_file', { path, offset: 0 }),
    r => reply(job.model, 'edit_file', { path, version: r.version, find: 'a - b', replace: 'a + b' }),
    () => reply(job.model, 'run_command', command),
    () => reply(job.model, 'run_command', { program: 'node', args: [path] }),
    () => reply(job.model))
  const asked: string[] = []
  await submit(p => { asked.push(p.kind); decide(p) })
  expect(bodies.join('')).not.toContain('project_command')
  expect(asked).toEqual(policy === 'full' ? [] : ['edit', 'command'])
  expect(readFileSync(join(root, 'notes.md'), 'utf8')).toBe('ok')
  expect(readFileSync(join(root, path), 'utf8')).toContain('a + b')
  expect((await view({ kind: 'review' })).commands.map((c: any) => c.exitCode)).toEqual([0, 0])
  expect(bodies.join('')).not.toContain(token)
  expect(JSON.stringify(conn.taskProgress(session, 't'))).not.toContain(token)
}, 60000)

it.runIf(win)('rejects cancelled, forged, cross-window and revoked auto approvals before model use', async () => {
  const confirm = vi.fn(async (_options: object) => false)
  const { conn, session, job, frame, bodies } = await setup(models[0], confirm)
  expect(conn.taskProgress(session, 't')).toBeNull()
  const request = { policy: 'full', selection: job.code.selection, accountId: job.accountId, model: job.model }
  expect(await conn.codePolicy(session, 't', request, frame)).toBeNull()
  Object.assign(job.code, { token: crypto.randomUUID() })
  await expect(conn.submitTask(job, undefined, undefined, frame)).rejects.toThrow('WORKBENCH_DENIED')
  confirm.mockResolvedValue(true)
  const token = await conn.codePolicy(session, 't', request, frame)
  Object.assign(job.code, { token })
  await expect(conn.submitTask(job, undefined, undefined, { ...frame, windowId: 9 })).rejects.toThrow('WORKBENCH_DENIED')
  await conn.codePolicy(session, 't', { revoke: token }, frame)
  await expect(conn.submitTask(job, undefined, undefined, frame)).rejects.toThrow('WORKBENCH_DENIED')
  expect(bodies).toEqual([])
})

it.runIf(win)('routes real commands through fresh host consent and returns output to the model', async () => {
  const { conn, session, job, frame, steps, view, submit, bodies } = await setup()
  const token = await conn.codePolicy(session, 't', {
    policy: 'host', selection: job.code.selection, accountId: job.accountId, model: job.model,
  }, frame)
  Object.assign(job.code, { token })
  steps.push(() => reply(job.model, 'project_command', { action: 'run', program: 'node', args: ['--version'], port: 0 }),
    () => reply(job.model))
  await submit(() => { throw Error('unexpected approval') })
  expect(bodies[0]).toContain('project_command')
  const [cmd] = (await view({ kind: 'review' })).commands
  expect(cmd.exitCode).toBe(0)
  expect(cmd.stdout).toMatch(/^v\d+/)
  expect(bodies[1]).toContain(cmd.stdout.trim())
  expect(bodies.join('')).not.toContain(token)
  await conn.codePolicy(session, 't', { revoke: token }, frame)
}, 30000)

it.runIf(win).each([false, true])('does not reapply an insertion after network loss, manual change=%s', async manual => {
  const { conn, session, job, root, frame, steps, submit, decide, store, bodies, view } = await setup()
  const read = () => reply(job.model, 'read_file', { path, offset: 0 })
  const edit = (r: {version:string}) => reply(job.model, 'edit_file', { path, version: r.version,
    find: '// user edit', replace: '// user edit\n// once' })
  steps.push(read, edit, () => { throw Error('offline') })
  await expect(submit(p => { decide(p) })).rejects.toThrow('AGENT_RESULT_UNKNOWN')
  const paused = conn.taskProgress(session, 't')
  expect(paused).toMatchObject({ status: 'paused', disconnected: true })
  const report = store().checkpoint('p', 't').partial
  expect(report).toContain('本地阶段记录')
  expect(report).toContain(path)
  expect(report).not.toContain('// user edit')
  expect(paused).not.toHaveProperty('codeRoot')
  const written = readFileSync(join(root, path), 'utf8')
  expect(written.match(/once/g)).toHaveLength(1)
  if (manual) writeFileSync(join(root, path), written + '// manual')
  let response
  steps.push(read, edit, result => { response = result; return reply(job.model) })
  const approvals: Pending[] = []
  await conn.submitTask({ ...job, resume: paused.id }, undefined, (event: {approval?:Pending}) => {
    if (event.approval) { approvals.push(event.approval); decide(event.approval) }
  }, frame)
  expect(approvals).toHaveLength(0)
  expect(response).toMatchObject(manual ? { error: expect.stringContaining('重复修改') } : { skipped: true })
  expect(bodies[3]).toContain(manual ? 'changed' : 'verified')
  expect(readFileSync(join(root, path), 'utf8')).toBe(written + (manual ? '// manual' : ''))
  expect((await view({ kind: 'review' })).changes).toHaveLength(1)
  expect(store().checkpoint('p', 't').recovery.verified).toBe(Number(!manual))
}, 30000)
