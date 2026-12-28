import { createRequire } from 'node:module'
import { expect, it } from 'vitest'
const load = createRequire(import.meta.url)
const { continuity, startBudget, reserve, settle, validBudget } = load('../../../electron/workbench/continuity.cjs')
const budget = { limit: 1000000, input: 10, output: 30 }

it('uses integer micro-yuan, persists outstanding holds and never resets spend on resume', () => {
  const account = startBudget(budget, undefined, 'model')
  const body = { max_tokens: 4096 }
  reserve(account, body, 'messages')
  expect(account.held).toBeGreaterThan(0)
  const resumed = startBudget(undefined, JSON.parse(JSON.stringify(account)), 'model')
  expect(resumed.uncertain).toBe(account.held)
  expect(resumed.held).toBe(0)
  settle(account, 100, 50)
  expect(account.spent).toBe(2500)
  expect(startBudget(budget, account, 'model').spent).toBe(2500)
  expect(() => startBudget(undefined, account, 'other')).toThrow('AGENT_PRICE')
  expect(() => reserve({ ...account, limit: 2500 }, {}, 'responses')).toThrow('AGENT_BUDGET')
  expect(validBudget({ ...budget, input: 0.125 })).toBe(true)
  for (const input of [0, -1, 1.2345, Infinity, '1']) expect(validBudget({ ...budget, input })).toBe(false)
})

it('folds only complete exchanges and detects cycles from unchanged observations', () => {
  const state = { activity: [], plan: [] }
  const flow = continuity(state)
  const history: object[] = []
  const input = [{ role: 'user', content: '原始目标' }]
  for (let i = 0; i < 100; i++) {
    const text = '观察' + i + 'x'.repeat(9000)
    flow.record({ name: 'read_file', args: { path: 'a', offset: i } }, { path: 'a', text })
    history.push({ type: 'function_call', call_id: i }, { type: 'function_call_output', output: text })
    const fresh = flow.prepare(input, history)
    expect(fresh.at(-1).content).toContain('原始目标')
    expect(history.length % 2).toBe(0)
    expect(JSON.stringify(history).length).toBeLessThan(150000)
    expect(flow.stalled()).toBe(false)
  }
  expect(state).toHaveProperty('compactions')
  for (let i = 0; i < 8; i++) {
    flow.record({ name: 'read_file', args: { path: String(i % 2) } }, { text: '不变' })
    flow.prepare(input, history)
  }
  expect(flow.stalled()).toBe(true)
})

it('retains the last complete tool exchange, removing older repeated input bytes', () => {
  const state = { activity: [], plan: [], contextSavedBytes: 0 }
  const flow = continuity(state)
  const input = [{ role: 'user', content: '原始目标' }]
  const history: object[] = []
  let sent = 0, baseline = 0, total = 0
  for (let i = 0; i < 12; i++) {
    const text = 'body-' + i + 'x'.repeat(7000)
    const batch = [{ type: 'function_call', call_id: i }, { type: 'function_call_output', call_id: i, output: text }]
    flow.record({ name: 'read_file', args: { path: 'file-' + i, offset: 0 } }, { text })
    history.push(...batch)
    total += Buffer.byteLength(JSON.stringify(batch))
    const prepared = flow.prepare(input, history)
    expect(history.slice(-2)).toEqual(batch)
    expect(prepared.at(-1).content).toContain('原始目标')
    sent += Buffer.byteLength(JSON.stringify([prepared, history]))
    baseline += total
  }
  expect(sent).toBeLessThan(baseline * 0.7)
  expect(state.contextSavedBytes).toBeGreaterThan(100000)
})

it('keeps confirmed writes, refreshes plans and nudges repeated unchanged reads after compaction', () => {
  const state = { code: 'edit', plan: ['old'], activity: [] }
  const flow = continuity(state)
  const input = [{ role: 'user', content: '完成工程' }]
  const read = (path: string, version = 'v1') =>
    flow.record({ name: 'read_file', args: { path, offset: 0 } }, { path, text: 'content', version })
  flow.record({ name: 'edit_file', args: {} }, { applied: true, path: 'fixed.js' })
  for (let i = 0; i < 32; i++) read('file-' + i)
  const first = flow.prepare(input, ['x'.repeat(40000)])[0].content
  expect(first).toContain('fixed.js')
  expect(first).not.toContain('连续重读')
  state.plan = ['new step']
  for (const path of ['file-11', 'file-20', 'file-15']) read(path)
  const next = flow.prepare(input, [])[0].content
  expect(next).toContain('连续重读')
  expect(next).toContain('new step')
  expect(next).not.toContain('old')
  expect(flow.stalled()).toBe(false)
  read('file-15', 'v2')
  expect(flow.prepare(input, [])[0].content).not.toContain('连续重读')
})

it('recognizes repeated successful command results despite timing jitter and resets on edits', () => {
  const flow = continuity({ code: 'edit', activity: [], plan: [] })
  const input = [{ role: 'user', content: '验证' }]
  function run(durationMs: number, stdout = 'built', cwd = '', truncated = false) {
    flow.record({ name: 'project_command', args: { program: 'npm', action: 'run', args: ['run', 'build'], cwd } },
      { exitCode: 0, durationMs, stdout, truncated })
    return flow.prepare(input, [])[0].content
  }
  expect(run(100)).toBe('验证')
  expect(run(200)).toContain('相同命令')
  expect(flow.stalled()).toBe(false)
  expect(run(300, 'changed')).toBe('验证')
  expect(run(310, 'changed', 'sub')).toBe('验证')
  flow.record({ name: 'edit_file', args: {} }, { applied: true, path: 'fixed.js' })
  expect(run(400)).toBe('验证')
  expect(run(410, 'built', '', true)).toBe('验证')
  for (const ms of [420, 430, 440]) run(ms)
  expect(flow.stalled()).toBe(true)
})

it('redirects an unchanged exploration loop once per edit before forcing a summary', () => {
  const state = { code: 'edit', plan: [{ step: '实现', status: 'in_progress' }] }
  const flow = continuity(state)
  function loop() {
    for (let i = 0; i < 3; i++) {
      flow.record({ name: 'list_project', args: {} }, { files: ['a'] })
      flow.prepare([{ content: '实现需求' }], [])
    }
  }
  loop()
  expect(flow.instructions('')).toContain('停止重复')
  expect(flow.stalled()).toBe(false)
  flow.record({ name: 'edit_file', args: {} }, { applied: true, path: 'a' })
  flow.prepare([{ content: '实现需求' }], [])
  loop()
  expect(flow.stalled()).toBe(false)
  loop()
  expect(flow.stalled()).toBe(true)
})

it('requires a current project check and completed plan, with no unresolved failures', () => {
  const state = { code: 'edit', plan: [{ step: '构建', status: 'in_progress' }] }
  const flow = continuity(state)
  const finish = () => {
    state.plan[0].status = 'completed'
    flow.record({ name: 'update_plan', args: {} }, { saved: true })
    return flow.ready()
  }
  const edit = (applied = true) => flow.record({ name: 'edit_file', args: {} }, { applied, path: 'a.js' })
  const run = (result: object, script = 'test', name = 'project_command') => flow.record({ name,
    args: { action: 'run', program: 'npm', args: ['run', script] } }, result)
  edit()
  expect(finish()).toBe(false)
  run({ exitCode: 0 }, 'test', 'run_command')
  expect(finish()).toBe(false)
  for (const result of [{ skipped: true }, { exitCode: null }, { exitCode: 1 }, { exitCode: 0, truncated: true }]) {
    run(result)
    expect(finish()).toBe(false)
  }
  run({ exitCode: 0 }, 'build')
  expect(finish()).toBe(false)
  run({ exitCode: 0, stdout: 'private output' })
  expect(finish()).toBe(true)
  edit(false)
  run({ exitCode: 0 })
  expect(finish()).toBe(false)
  edit()
  expect(finish()).toBe(false)
  run({ exitCode: 0 })
  expect(finish()).toBe(true)
  const memory = Reflect.get(state, 'workMemory')
  expect(JSON.stringify(memory)).not.toMatch(/private output|npm/)
  const resumed = continuity(state, memory)
  resumed.record({ name: 'update_plan', args: {} }, { saved: true })
  expect(resumed.ready()).toBe(false)
  expect(resumed.prepare([{ content: '继续' }], [])[0].content).toContain('historical')
  expect(state).toMatchObject({ work: { exits: 0, edits: 2, stale: 3 } })
  const read = { code: 'read', plan: [] }
  continuity(read, memory)
  expect(read).not.toHaveProperty('workMemory')
})

it('uses pre-document checks as advice only and invalidates the advice on source changes or resume', () => {
  const state = { code: 'edit', plan: [{ step: '交付', status: 'completed' }], activity: [] }
  const flow = continuity(state)
  const edit = (path: string) => flow.record({ name: 'edit_file', args: {} }, { applied: true, path })
  const test = (exitCode: number) => flow.record({ name: 'project_command',
    args: { action: 'run', program: 'npm', args: ['test'] } }, { exitCode })
  edit('src/a.js')
  test(0)
  edit('README.md')
  edit('docs/setup.md')
  flow.record({ name: 'update_plan', args: {} }, { saved: true })
  expect(flow.instructions('')).toContain('文档不参与')
  expect(flow.documentReceipt()).toMatchObject({ previousExitZero: ['test'], checkedAfterWrite: false })
  expect(flow.prepare([{ content: '交付' }], [])[0].content).toContain('beforeDocs')
  expect(flow.ready()).toBe(false)
  expect(state).toMatchObject({ work: { exits: 0, stale: 1 } })
  const resumed = continuity({ ...state }, Reflect.get(state, 'workMemory'))
  expect(resumed.instructions('')).not.toContain('beforeDocs')
  expect(resumed.documentReceipt()).toBeUndefined()
  edit('docs/build.js')
  expect(flow.documentReceipt()).toBeUndefined()
  expect(flow.instructions('')).not.toContain('beforeDocs')
  test(1)
  edit('README.md')
  expect(flow.instructions('')).not.toContain('beforeDocs')
})

it('bounds planned edit history, drops superseded excerpts and retains the latest exchange', () => {
  const flow = continuity({ code: 'edit', plan: [{ step: '交付', status: 'in_progress' }], activity: [] })
  const input = [{ content: '任务' }], history: string[] = []
  const read = (path: string) => {
    flow.record({ name: 'read_file', args: { path, offset: 0 } }, { text: 'old-' + path, version: 'v' })
    history.push(path, 'x'.repeat(8000))
    return flow.prepare(input, history)[0].content
  }
  read('a.js'); read('b.js')
  expect(read('c.js')).toContain('old-a.js')
  expect(history).toEqual(['c.js', 'x'.repeat(8000)])
  flow.record({ name: 'edit_file', args: {} }, { applied: true, path: 'a.js' })
  const prepared = flow.prepare(input, history)[0].content
  expect(prepared).not.toContain('old-a.js')
  expect(prepared).toContain('old-b.js')
})

it('delivers a fresh multi-file batch once before compacting it as a complete exchange', () => {
  const state = { code: 'edit', plan: [{ step: '修复', status: 'in_progress' }], activity: [] }
  const flow = continuity(state)
  const input = [{ content: '完成修复' }]
  const history: object[] = []
  for (let round = 0; round < 2; round++) {
    const batch = []
    for (let n = 0; n < 6; n++) {
      const args = { path: `${round}-${n}.js`, offset: 0 }
      const result = { version: 'v1', text: 'a'.repeat(8000) }
      const call = { name: 'read_file', args }
      flow.record(call, result)
      batch.push(call, result)
    }
    history.push(...batch)
    flow.prepare(input, history)
    expect(history).toEqual(batch)
  }
  history.push({ name: 'update_plan' }, { saved: true })
  flow.prepare(input, history)
  expect(history).toHaveLength(2)
  expect(state).toMatchObject({ compactions: 2 })
})

it('retains adjacent pages during mixed exploration and stops nudging after progress', () => {
  const state = { code: 'edit', plan: [{ step: '实现', status: 'in_progress' }], activity: [] }
  const flow = continuity(state)
  const history: string[] = []
  const input = [{ content: '完成修改' }]
  const read = (path: string) => {
    flow.record({ name: 'read_file', args: { path, offset: 0 } }, { text: 'data', version: 'v' })
    history.push(path, 'x'.repeat(6500))
    flow.prepare(input, history)
  }
  const plan = () => flow.record({ name: 'update_plan', args: {} }, { saved: true })
  plan(); read('a'); read('b'); read('a')
  flow.record({ name: 'search_project', args: { query: 'other' } }, { matches: [] })
  state.plan[0].step = '重写名字不算新进展'
  plan(); read('b'); read('c')
  expect(flow.stalled()).toBe(false)
  expect(flow.instructions('')).toContain('计划进度未变')
  expect(history).toHaveLength(10)
  flow.record({ name: 'edit_file', args: {} }, { applied: true, path: 'a' })
  read('d')
  expect(flow.instructions('')).not.toContain('计划进度未变')
  expect(history).toHaveLength(2)
})

it('recovers an actionable match after mixed reads even without repeated planning, then invalidates it', () => {
  const state = { code: 'edit', plan: [{ step: '修复', status: 'in_progress' }], activity: [] }
  const flow = continuity(state)
  const history: string[] = []
  const path = 'file.js', version = 'a'.repeat(64)
  const input = [{ content: '修改' }]
  const record = (name: string, args: object, result: object) => {
    flow.record({ name, args }, result)
    history.push(name, 'x'.repeat(8000))
    return flow.prepare(input, history)[0].content
  }
  record('search_project', { query: 'target' }, { matches: [{ path, version, line: 82, context: 'target()' }] })
  for (const offset of [0, 8000, 0, 16000, 8000]) {
    record('read_file', { path, offset }, { path, version, text: 'source' })
  }
  expect(flow.instructions('')).toContain('edit_file')
  expect(flow.instructions('')).not.toContain('target()')
  const memo = record('list_project', { folder: '' }, { entries: [] })
  expect(memo).toContain('editContext')
  expect(memo).toContain('target()')
  expect(record('read_file', { path, offset: 0 }, { path, version: 'newer', text: 'new' })).not.toContain('target()')
  record('edit_file', {}, { applied: true, path })
  expect(flow.instructions('')).not.toContain('edit_file')
})

it('keeps the pending delivery visible when replanning after test and build, without forcing completion', () => {
  const state = { code: 'edit', plan: [{ step: '修改代码', status: 'in_progress' }], activity: [] }
  const flow = continuity(state)
  const plan = () => flow.record({ name: 'update_plan', args: {} }, { saved: true })
  const run = (script: string, exitCode = 0) => flow.record({ name: 'project_command',
    args: { action: 'run', program: 'npm', args: ['run', script] } }, { exitCode })
  plan()
  flow.record({ name: 'edit_file', args: {} }, { applied: true, path: 'core.js' })
  run('test'); run('build')
  state.plan = [{ step: '修改代码', status: 'completed' }, { step: '交付 README 用户数据', status: 'in_progress' }]
  plan()
  state.plan = [{ step: '重新探索', status: 'in_progress' }]
  plan(); plan()
  expect(flow.deliveryReceipt()).toMatchObject({ previousPending: ['交付 README 用户数据'], files: ['core.js'] })
  expect(flow.instructions('')).toContain('测试和构建')
  expect(flow.instructions('')).not.toContain('用户数据')
  expect(flow.ready()).toBe(false)
  run('test', 1)
  expect(flow.deliveryReceipt()).toBeUndefined()
  run('test')
  flow.record({ name: 'edit_file', args: {} }, { applied: true, path: 'more.js' })
  expect(flow.deliveryReceipt()).toBeUndefined()
  expect(flow.instructions('')).not.toContain('测试和构建')
})

it('keeps checked work on equal-count plan replacement and allows an explicit reopening', () => {
  const state = { code: 'edit', plan: [{ step: '实现', status: 'completed' }, { step: '说明', status: 'pending' }] }
  const flow = continuity(state)
  flow.record({ name: 'edit_file', args: {} }, { applied: true, path: 'a.js' })
  for (const script of ['test', 'build']) flow.record({ name: 'project_command',
    args: { action: 'run', program: 'npm', args: ['run', script] } }, { exitCode: 0 })
  const steps = [state.plan[0], { step: '重新盘点', status: 'pending' }]
  expect(flow.reviewPlan({ steps })).toMatchObject({ saved: false, delivery: { previousPending: ['说明'] } })
  expect(flow.reviewPlan({ steps, review: 'reopen' })).toBeUndefined()
  expect(flow.reviewPlan({ steps: state.plan.map(p => ({ ...p, status: 'completed' })) })).toBeUndefined()
  flow.record({ name: 'project_command', args: { action: 'run', program: 'npm', args: ['test'] } }, { exitCode: 1 })
  expect(flow.reviewPlan({ steps })).toBeUndefined()
})

it('keeps the rejected plan correction through README and diff churn without completing work', () => {
  const state = { code: 'edit', activity: [], plan: [
    { step: '实现', status: 'completed' }, { step: '交付', status: 'pending' },
  ] }
  const flow = continuity(state, undefined, '写 README.md')
  flow.record({ name: 'edit_file', args: {} }, { applied: true, path: 'README.md' })
  for (const script of ['test', 'build']) flow.record({ name: 'project_command',
    args: { action: 'run', program: 'npm', args: ['run', script] } }, { exitCode: 0 })
  const history = ['old'.repeat(900)]
  flow.prepare([{ content: 'goal' }], history)
  for (const step of ['检查项目', '核对文件']) {
    const args = { steps: [state.plan[0], { step, status: 'pending' }] }
    flow.record({ name: 'update_plan', args }, flow.reviewPlan(args))
    flow.record({ name: 'read_file', args: { path: 'README.md', offset: 0 } }, { text: 'docs', version: 'v1' })
    flow.record({ name: 'git_diff', args: {} }, { status: 'none' })
    history.push('read'.repeat(500), 'diff')
    const report = flow.prepare([{ content: 'goal' }], history)[0].content
    expect(report).toContain('交付')
    expect(flow.instructions('')).toContain('原样保留')
    expect(flow.ready()).toBe(false)
  }
  flow.record({ name: 'edit_file', args: {} }, { applied: true, path: 'app.js' })
  expect(flow.instructions('')).not.toContain('原样保留')
})

it('requires explicit documentation review and both prior checks, never reviving historical checks', () => {
  const state = { code: 'edit', plan: [{ step: '交付', status: 'completed' }] }
  const flow = continuity(state, undefined, '写 README.md 并汇报')
  const edit = (path: string) => flow.record({ name: 'edit_file', args: {} }, { applied: true, path })
  const finish = (review = 'docs_only') => {
    flow.record({ name: 'update_plan', args: { review } }, { saved: true })
    return flow.ready()
  }
  edit('core.js')
  for (const script of ['test', 'build']) flow.record({ name: 'project_command',
    args: { action: 'run', program: 'npm', args: ['run', script] } }, { exitCode: 0 })
  expect(flow.reviewPlan({ steps: state.plan })).toMatchObject({ saved: false })
  expect(flow.reviewPlan({ steps: state.plan, review: 'verified' })).toBeUndefined()
  expect(finish('normal')).toBe(false)
  edit('README.md')
  expect(finish('normal')).toBe(false)
  expect(finish()).toBe(true)
  expect(state).toMatchObject({ work: { exits: 0, stale: 2 } })
  const resumed = continuity(state, Reflect.get(state, 'workMemory'))
  resumed.record({ name: 'update_plan', args: { review: 'docs_only' } }, { saved: true })
  expect(resumed.ready()).toBe(false)
  edit('src/code.js')
  expect(finish()).toBe(false)
})

it('reviews cross-file collection projections without persisting source or forwarding private fields', () => {
  const state = { code: 'edit', plan: [], activity: [] }
  const flow = continuity(state)
  flow.observeWrite('adapter.ts', 'rows.map(({id, name, rates}) => ({ id, name, rate: rates.at(-1) }))', 'a')
  flow.observeWrite('domain.js', `rows.push({ id, name, rates, currency, privateKey: 'sensitive' })`, 'b')
  expect(flow.fieldCandidates()).toEqual([{ from: 'domain.js', to: 'adapter.ts', collection: 'rows', line: 1, missing: ['currency'] }])
  expect(JSON.stringify(state)).not.toContain('sensitive')
  flow.observeWrite('adapter.ts', 'rows.map(x => ({ id: x.id, name: x.name, currency: x.currency, rates: x.rates }))', 'c')
  expect(flow.fieldCandidates()).toEqual([])
  flow.observeWrite('adapter.ts', 'rows.map(x => ({ id: x.id, name: x.name }))', 'd')
  flow.record({ name: 'read_file', args: { path: 'adapter.ts' } }, { version: 'changed', text: 'updated' })
  expect(flow.fieldCandidates()).toEqual([])
})

it('resolves used destructuring aliases across layers without counting unused bindings', () => {
  const review = load('../../../electron/workbench/fieldReview.cjs').fieldReview()
  review.observe('search.ts', 'hits.push({ id, offset, length, internalKey })', '1')
  review.observe('api.ts', 'hits.map(({ id: key, offset: pos, length: size }) => ({ ref: key, start: pos }))', '2')
  expect(review.candidates()).toMatchObject([{ missing: ['length'] }])
  review.observe('api.ts', 'hits.map(({ id: key, offset: pos, length: size }) => ({ ref: key, start: pos, count: size }))', '3')
  expect(review.candidates()).toEqual([])
})

it('skips dynamic projections, fixtures and invalid syntax and forgets superseded shapes', () => {
  const review = load('../../../electron/workbench/fieldReview.cjs').fieldReview()
  review.observe('a.cjs', 'rows.push({ id, name, count })', '1')
  for (const [path, text] of [['tests/fixture.js', 'rows.map(r => ({ id, name }))'], ['b.ts', 'rows.map(r => ({ id, name, ...r }))'],
    ['c.tsx', 'items.map(r => ({ id, name }))'], ['d.js', 'rows.map(r => ({ id, name }))']]) review.observe(path, text, '2')
  expect(review.candidates()).toHaveLength(1)
  review.observe('d.js', 'rows.map(', '3')
  expect(review.candidates()).toEqual([])
})

it('narrows verified handoffs without splitting fresh tool pairs or carrying results across code edits', () => {
  const state = { code: 'edit', plan: [{ step: 'verify', status: 'in_progress' }], activity: [] }
  const flow = continuity(state)
  const input = [{ content: 'goal' }]
  const history = ['old source'.repeat(1400)]
  const edit = (path: string) => flow.record({ name: 'edit_file', args: { path } }, { path, applied: true })
  edit('app.js')
  flow.prepare(input, history)
  for (const args of [['test'], ['run', 'build']]) flow.record({ name: 'project_command', args: { action: 'run', program: 'npm', args } },
    { exitCode: 0, stdout: args.length === 1 ? '12 tests passed' : 'built 4 files' })
  history.push('call', 'reply')
  const report = flow.prepare(input, history)[0].content
  expect(history).toEqual(['call', 'reply'])
  expect(report).toContain('12 tests passed')
  expect(report).toContain('built 4 files')
  expect(report.length).toBeLessThan(1500)
  edit('README.md')
  history.push('doc', 'written')
  expect(flow.prepare(input, history)[0].content).toContain('"beforeDocs":true')
  edit('app.js')
  expect(flow.deliveryReceipt()).toBeUndefined()
  expect(flow.prepare(input, history)[0].content).not.toContain('outputTail')
})

it('retains failed README probes across planning and prevents post-document plan regression', () => {
  const state = { code: 'edit', plan: [{ step: 'code', status: 'completed' }, { step: 'docs', status: 'in_progress' }], activity: [] }
  const flow = continuity(state, undefined, '写 README.md 并汇报')
  const input = [{ content: 'goal' }]
  const history = ['source'.repeat(2400)]
  const edit = (path: string) => flow.record({ name: 'edit_file', args: { path } }, { path, applied: true })
  edit('core.js')
  for (const args of [['test'], ['run', 'build']]) flow.record({ name: 'project_command', args: { action: 'run', program: 'npm', args } }, { exitCode: 0 })
  flow.prepare(input, history)
  flow.record({ name: 'read_file', args: { path: 'README.md', offset: 0 } }, { error: 'missing', missing: true })
  history.push('read', 'unavailable')
  flow.prepare(input, history)
  flow.record({ name: 'update_plan', args: {} }, { saved: true })
  history.push('plan', 'saved')
  expect(flow.prepare(input, history)[0].content).toContain('"path":"README.md","missing":true')
  expect(history).toEqual(['read', 'unavailable', 'plan', 'saved'])
  expect(flow.instructions('')).toContain('version=new')
  edit('README.md')
  const steps = [{ step: 'start over', status: 'in_progress' }]
  expect(flow.reviewPlan({ steps })).toMatchObject({ saved: false, documentReview: { checkedAfterWrite: false } })
  expect(flow.reviewPlan({ steps, review: 'reopen' })).toBeUndefined()
  expect(flow.instructions('')).not.toContain('version=new')
})

function checkedDocuments(prompt: string) {
  const steps = [{ step: '交付', status: 'completed' }]
  const flow = continuity({ code: 'edit', plan: steps }, undefined, prompt)
  const edit = (path: string) => flow.record({ name: 'edit_file', args: { path } }, { path, applied: true })
  edit('app.js')
  for (const script of ['test', 'build']) flow.record({ name: 'project_command',
    args: { action: 'run', program: 'npm', args: ['run', script] } }, { exitCode: 0 })
  return { flow, edit, steps }
}

it('reviews each named document after partial delivery and keeps distinct README scopes', () => {
  const { flow, edit, steps } = checkedDocuments('写 README.md、docs/README.md 和 USAGE.md。')
  edit('docs/README.md')
  expect(flow.reviewPlan({ steps, review: 'docs_only' })).toMatchObject({
    saved: false, pendingDocs: [{ path: 'README.md' }, { path: 'USAGE.md' }],
  })
  edit('README.md')
  flow.record({ name: 'update_plan', args: { review: 'docs_only' } }, { saved: true })
  expect(flow.ready()).toBe(false)
  edit('USAGE.md')
  expect(flow.reviewPlan({ steps, review: 'docs_only' })).toBeUndefined()
  flow.record({ name: 'update_plan', args: { review: 'docs_only' } }, { saved: true })
  expect(flow.ready()).toBe(true)
})

it('keeps existing and inaccessible documents distinct without promoting paths to instructions', () => {
  const { flow, steps } = checkedDocuments('仅参考 docs/guide.md 和 PRIVATE.md 及“使用 说明.md”')
  const read = (path: string, result: object) => flow.record({ name: 'read_file', args: { path, offset: 0 } }, result)
  read('docs/guide.md', { version: 'v1', text: 'private text' })
  read('PRIVATE.md', { error: 'unavailable' })
  flow.record({ name: 'update_plan', args: {} }, { saved: true })
  expect(flow.reviewPlan({ steps })).toMatchObject({ pendingDocs: [
    { path: 'docs/guide.md', version: 'v1' }, { path: 'PRIVATE.md', unavailable: true }, { path: '使用 说明.md' },
  ] })
  expect(flow.instructions('')).not.toMatch(/version=new|PRIVATE.md|private text/)
  expect(flow.reviewPlan({ steps, review: 'verified' })).toBeUndefined()
})

it('sends one verified file list and drops old exchanges on final plan approval', () => {
  const state = { code: 'edit', plan: [{ step: 'verify', status: 'in_progress' }], activity: [] }
  const flow = continuity(state)
  const history = ['old-source'.repeat(220)]
  const input = [{ content: 'goal' }]
  flow.record({ name: 'edit_file', args: {} }, { applied: true, path: 'src/main.js' })
  flow.prepare(input, history)
  for (const script of ['test', 'build']) flow.record({ name: 'project_command',
    args: { action: 'run', program: 'npm', args: ['run', script] } }, { exitCode: 0, stdout: script + ' OK' })
  history.push('build call', 'build result')
  const report = flow.prepare(input, history)[0].content
  expect(report.split('src/main.js')).toHaveLength(2)
  expect(history).toEqual(['build call', 'build result'])
  state.plan[0].status = 'completed'
  flow.record({ name: 'update_plan', args: {} }, { saved: true })
  history.push('plan call', 'saved')
  const summary = flow.prepare(input, history)[0].content
  expect(history).toEqual(['plan call', 'saved'])
  expect(summary).toContain('test OK')
  expect(summary).toContain('build OK')
  expect(summary).toContain('src/main.js')
})

it('summarizes unchanged verified writes once and preserves explicit rereads, paging and changed versions', () => {
  const state = { code: 'edit', plan: [], activity: [] }
  const flow = continuity(state)
  const text = 'a'.repeat(1800) + 'privateMiddle' + 'b'.repeat(1800)
  const paths = ['README.md', 'tests/check.cjs', 'src/a.js', 'src/b.js', 'src/c.js']
  for (const path of paths) flow.record({ name: 'edit_file', args: { path } }, { path, applied: true, version: 'v1' })
  const read = (path: string, version = 'v1', next: number | null = null) => {
    const call = { name: 'read_file', args: { path, offset: 0 } }
    const result = { path, version, text, next }
    flow.record(call, result)
    const sent = flow.readResult(call.args, result)
    expect(result.text).toBe(text)
    return sent
  }
  expect(read(paths[0]).text).toBe(text)
  for (const script of ['test', 'build']) flow.record({ name: 'project_command',
    args: { action: 'run', program: 'npm', args: ['run', script] } }, { exitCode: 0 })
  expect(read(paths[2], 'v1', 3600).text).toBe(text)
  const batch = paths.map(path => read(path))
  expect(JSON.stringify(batch).length).toBeLessThan(3500)
  expect(JSON.stringify(batch)).not.toContain('privateMiddle')
  expect(batch[0]).toMatchObject({ unchanged: true, version: 'v1', path: 'README.md' })
  expect(read(paths[0]).text).toBe(text)
  expect(read('unknown.js').text).toBe(text)
  expect(read(paths[2], 'v2').text).toBe(text)
  expect(flow.deliveryReceipt()).toBeUndefined()
})

it('stops three equivalent rejected plan cycles without marking pending items complete', () => {
  const state = { code: 'edit', plan: [{ step: '核对文档', status: 'pending' }], activity: [] }
  const flow = continuity(state)
  flow.record({ name: 'edit_file', args: {} }, { path: 'README.md', version: 'v1', applied: true })
  for (const script of ['test', 'build']) flow.record({ name: 'project_command',
    args: { action: 'run', program: 'npm', args: ['run', script] } }, { exitCode: 0 })
  const turn = (name: string, args: object, result: object) => {
    flow.record({ name, args }, result)
    flow.prepare([{ content: 'goal' }], [])
  }
  flow.prepare([{ content: 'goal' }], [])
  for (const step of ['检查', '重新检查', '再次核对']) {
    const args = { steps: [{ step, status: 'pending' }] }
    turn('read_file', { path: 'README.md', offset: 0 }, { version: 'v1', text: 'same' })
    turn('git_diff', { path: '' }, { status: 'none' })
    expect(flow.stalled()).toBe(false)
    turn('update_plan', args, flow.reviewPlan(args))
  }
  expect(flow.stalled()).toBe(true)
  expect(flow.ready()).toBe(false)
  expect(state.plan[0].status).toBe('pending')
})

it('keeps docs-only scope and exact rereads available after rejected planning and diff checks', () => {
  const state = { mode: 'codex', code: 'edit', plan: [{ step: '代码', status: 'completed' }, { step: '说明', status: 'pending' }] }
  const flow = continuity(state, undefined, '写 README.md')
  const edit = (path: string) => flow.record({ name: 'edit_file', args: { path } }, { path, version: 'v1', applied: true })
  edit('report.js')
  for (const script of ['test', 'build']) flow.record({ name: 'project_command',
    args: { action: 'run', program: 'npm', args: ['run', script] } }, { exitCode: 0 })
  edit('README.md')
  const args = { steps: [{ step: '重新分析', status: 'pending' }] }
  flow.record({ name: 'update_plan', args }, flow.reviewPlan(args))
  const read = { path: 'README.md', offset: 0 }
  const result = { path: read.path, version: 'v1', text: '用法'.repeat(500), next: null }
  flow.record({ name: 'read_file', args: read }, result)
  const receipt = flow.readResult(read, result)
  expect(receipt).toMatchObject({ unchanged: true, checkedAfterWrite: false })
  expect(flow.readResult(read, result).text).toBe(result.text)
  flow.record({ name: 'git_diff', args: {} }, { status: 'none' })
  expect(flow.instructions('')).toContain('review=docs_only')
  expect(flow.instructions('')).toContain('原样保留')
  flow.record({ name: 'update_plan', args }, flow.reviewPlan(args))
  expect(flow.instructions('')).toContain('停止重新规划')
  expect(flow.deliveryReceipt()).toBeUndefined()
  expect(flow.ready()).toBe(false)
  edit('report.js')
  expect(flow.readResult(read, result).text).toBe(result.text)
  expect(flow.instructions('')).not.toContain('review=docs_only')
})

it('restores the plan after compaction and rejects a proposal as evidence even if its labels match', () => {
  const plan = [{ step: 'deliver report', status: 'pending' }]
  const flow = continuity({ mode: 'codex', code: 'edit', plan, activity: [] })
  const input = [{ role: 'user', content: 'task' }]
  const pair = (saved: boolean) => [
    { type: 'function_call', call_id: 'a', name: 'update_plan', arguments: JSON.stringify({ steps: plan }) },
    { type: 'function_call_output', call_id: 'a', output: JSON.stringify({ saved }) },
  ]
  expect(flow.prepare(input, pair(true))[0].content).not.toContain('deliver report')
  expect(flow.prepare(input, pair(false))[0].content).toContain('deliver report')
  expect(flow.prepare(input, [])[0].content).toContain('deliver report')
})

it('shows a large native search batch once and retains a usable target while exploring', () => {
  const state = { mode: 'codex', code: 'edit', plan: [{ step: 'fix', status: 'in_progress' }], activity: [] }
  const flow = continuity(state)
  const input = [{ content: 'fix' }]
  const history: string[] = []
  for (let i = 0; i < 3; i++)
    flow.record({ name: 'read_file', args: { path: 'a.js', offset: 0 } }, { text: 'a', version: 'v' })
  flow.record({ name: 'search_project', args: { query: 'value' } },
    { matches: [{ path: 'a.js', version: 'v', line: 1, context: 'return value' }] })
  history.push('search', 'x'.repeat(40000))
  flow.prepare(input, history)
  expect(history).toHaveLength(2)
  history.push('read', 'next')
  const next = flow.prepare(input, history)
  expect(history).toEqual(['read', 'next'])
  expect(next[0].content).toContain('return value')
})

it('counts post-check batches, preserves pending items and never infers a missing README from an error', () => {
  for (const missing of [true, false]) {
    const state = { mode: 'codex', code: 'edit', plan: [{ step: '说明', status: 'pending' }], activity: [] }
    const flow = continuity(state, undefined, '写 README.md')
    const next = () => flow.prepare([{ content: '写 README.md' }], [])
    flow.record({ name: 'edit_file', args: { path: 'a.js' } }, { path: 'a.js', applied: true })
    for (const script of ['test', 'build']) flow.record({ name: 'project_command',
      args: { action: 'run', program: 'npm', args: ['run', script] } }, { exitCode: 0 })
    flow.checkReadme(() => missing)
    next()
    for (let i = 0; i < 3; i++) {
      for (const path of ['a', 'b', 'c']) flow.record({ name: 'git_diff', args: { path } }, { status: 'none', i })
      next()
      expect(flow.deliveryFocus()).toBe(missing && i === 2)
    }
    expect(flow.ready()).toBe(false)
    expect(state.plan[0].status).toBe('pending')
    flow.record({ name: 'update_plan', args: { steps: state.plan } }, { saved: true })
    next()
    expect(flow.deliveryFocus()).toBe(false)
  }
})

it('restores verification tools after a documentation handoff without claiming a recheck', () => {
  const state = { mode: 'codex', code: 'edit', plan: [{ step: '报告', status: 'pending' }], activity: [] }
  const flow = continuity(state, undefined, '写 README.md')
  const next = () => flow.prepare([{ content: '交付' }], [])
  const edit = (path: string) => flow.record({ name: 'edit_file', args: { path } }, { path, applied: true })
  edit('a.js')
  for (const script of ['test', 'build']) flow.record({ name: 'project_command',
    args: { action: 'run', program: 'npm', args: ['run', script] } }, { exitCode: 0 })
  edit('README.md')
  next()
  expect(flow.documentDecision()).toBe(true)
  expect(flow.ready()).toBe(false)
  flow.record({ name: 'update_plan', args: { steps: state.plan, review: 'reopen' } }, { saved: true })
  next()
  expect(flow.documentDecision()).toBe(false)
  for (let i = 0; i < 3; i++) {
    if (i) next() // A rejected external command did not dispatch a tool.
    flow.record({ name: 'git_diff', args: { path: String(i) } }, { status: 'none' })
    next()
  }
  expect(flow.deliveryFocus()).toBe(true)
  expect(flow.instructions('')).toContain('review=docs_only')
  expect(flow.ready()).toBe(false)
  edit('a.js')
  next()
  expect(flow.deliveryFocus()).toBe(false)
  expect(flow.documentReceipt()).toBeUndefined()
})

it('returns to the document decision on exact repeat probes after reopen, never on new or stale evidence', () => {
  for (const variant of ['repeat', 'changed', 'partial', 'source', 'newDoc']) {
    const state = { mode: 'codex', code: 'edit', plan: [{ step: '交付', status: 'pending' }], activity: [] }
    const flow = continuity(state, undefined, '写 README.md')
    const next = () => flow.prepare([{ content: '交付' }], [])
    const edit = (path: string) => flow.record({ name: 'edit_file', args: { path } }, { path, version: 'v', applied: true })
    const reopen = () => {
      flow.record({ name: 'update_plan', args: { steps: state.plan, review: 'reopen' } }, { saved: true })
      next()
      expect(flow.deliveryFocus()).toBe(false)
    }
    const read = (version: string, truncated = false) => flow.record({ name: 'read_file', args: { path: 'a.js', offset: 0 } },
      { path: 'a.js', version, text: 'value', truncated })
    const diff = (status: string) => flow.record({ name: 'git_diff', args: { path: '' } }, { status })
    edit('a.js')
    for (const script of ['test', 'build']) flow.record({ name: 'project_command',
      args: { action: 'run', program: 'npm', args: ['run', script] } }, { exitCode: 0 })
    edit('README.md')
    next()
    reopen()
    read('v')
    diff('none')
    next()
    expect(flow.deliveryFocus()).toBe(false)
    for (const path of ['x', 'y']) {
      flow.record({ name: 'list_project', args: { folder: path } }, { entries: [] })
      next()
    }
    expect(flow.documentDecision()).toBe(true)
    reopen()
    if (variant === 'newDoc') {
      edit('README.md')
      next()
      reopen()
    }
    diff(variant === 'changed' ? 'ready' : 'none')
    read(variant === 'source' ? 'changed' : 'v', variant === 'partial')
    next()
    expect(flow.documentDecision()).toBe(variant === 'repeat')
    expect(flow.ready()).toBe(false)
    expect(flow.instructions('').includes('查阅不等于复验')).toBe(variant === 'repeat')
  }
})

it('bounds three unchanged reopen cycles without certifying pending work or hiding a new probe', () => {
  for (const fresh of [false, true]) {
    const state = { mode: 'codex', code: 'edit', plan: [{ step: '复核', status: 'pending' }], activity: [] }
    const flow = continuity(state, undefined, '写 README.md')
    const next = () => flow.prepare([{ content: '交付' }], [])
    const edit = (path: string) => flow.record({ name: 'edit_file', args: { path } }, { path, applied: true })
    const inspect = (folder: string) => {
      flow.record({ name: 'list_project', args: { folder } }, { entries: [] })
      next()
    }
    const reopen = () => {
      expect(flow.documentDecision()).toBe(true)
      flow.record({ name: 'update_plan', args: { steps: state.plan, review: 'reopen' } }, { saved: true })
      next()
    }
    edit('a.js')
    for (const script of ['test', 'build']) flow.record({ name: 'project_command',
      args: { action: 'run', program: 'npm', args: ['run', script] } }, { exitCode: 0 })
    edit('README.md')
    next()
    reopen()
    for (const name of ['a', 'b', 'c']) inspect(name)
    for (const name of ['c', 'a', fresh ? 'new' : 'b']) {
      expect(flow.stalled()).toBe(false)
      reopen()
      inspect(name)
    }
    expect(flow.stalled()).toBe(!fresh)
    expect(flow.ready()).toBe(false)
    expect(state.plan[0].status).toBe('pending')
    expect(flow.pauseReport().join(' ')).toContain('复核')
  }
})

it('keeps small delivery excerpts only as data for review and clears them on edits', () => {
  const state = { mode: 'codex', code: 'edit', plan: [{ step: '交付', status: 'pending' }], activity: [] }
  const flow = continuity(state, undefined, '写 README.md')
  const next = () => flow.prepare([{ content: 'done' }], [])[0].content
  const edit = (path: string) => flow.record({ name: 'edit_file', args: { path, version: 'new', replace: 'READ_ME_DATA' } },
    { path, version: 'v', applied: true })
  edit('a.js')
  for (const script of ['test', 'build']) {
    flow.record({ name: 'project_command', args: { action: 'run', program: 'npm', args: ['run', script] } },
      { exitCode: 0, stdout: script === 'test' ? '✔ TEST_DATA\n' + 'x'.repeat(400) : 'ok' })
  }
  expect(next()).not.toContain('TEST_DATA')
  edit('README.md')
  const memo = next()
  expect(memo).toContain('READ_ME_DATA')
  expect(memo).toContain('TEST_DATA')
  expect(flow.instructions('') + JSON.stringify(state)).not.toMatch(/TEST_DATA|READ_ME_DATA/)
  edit('a.js')
  expect(next()).not.toMatch(/TEST_DATA|READ_ME_DATA/)
})

it('replaces pre-document suite evidence with the exact targeted recheck', () => {
  const state = { mode: 'codex', code: 'edit', plan: [{ step: '交付', status: 'pending' }], activity: [] }
  const flow = continuity(state, undefined, '写 README.md')
  const next = () => flow.prepare([{ content: 'done' }], [])[0].content
  const run = (program: string, args: string[], stdout: string) =>
    flow.record({ name: 'project_command', args: { action: 'run', program, args } }, { exitCode: 0, stdout })
  for (const path of ['a.js', 'README.md']) {
    flow.record({ name: 'edit_file', args: { path } }, { path, version: 'v', applied: true })
    if (path === 'a.js') {
      run('npm', ['test'], 'OLD_SUITE')
      run('npm', ['run', 'build'], 'OLD_BUILD')
    }
  }
  expect(next()).toContain('beforeDocs')
  run('node', ['--test', 'inventory.test.cjs'], 'TARGET')
  expect(next()).not.toContain('"checkedAfterWrite":true')
  run('npm', ['run', 'build'], 'NEW_BUILD')
  const memo = next()
  expect(memo).toContain('"checkedAfterWrite":true')
  expect(memo).toContain('inventory.test.cjs')
  expect(memo).toContain('NEW_BUILD')
  expect(memo).not.toMatch(/beforeDocs|OLD_SUITE|OLD_BUILD/)
})
