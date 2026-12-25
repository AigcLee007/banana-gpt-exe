import { createRequire } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import { expect, it, onTestFinished } from 'vitest'
const load = createRequire(import.meta.url)
const { workspaceStorage } = load('../../../electron/workbench/workspaceStorage.cjs')
const { taskContext } = load('../../../electron/workbench/taskContext.cjs')
const done = (prompt: string, answer = '完成') => ({ prompt, answer, status: 'done', error: '' })
const current = { prompt: '继续设计', answer: '', status: 'running', error: '' }

it('uses only visible successful history and always preserves the latest user request verbatim', () => {
  const turns = [done('最初目标', '蓝色'), { ...done('private'), status: 'error' }, current]
  expect(taskContext(turns)).toEqual({ compressed: 0, input: [
    { role: 'user', content: '最初目标' }, { role: 'assistant', content: '蓝色' },
    { role: 'user', content: '继续设计' },
  ] })
  expect(() => taskContext([{ ...current, prompt: '茶'.repeat(175000) }])).toThrow('CONTEXT_LIMIT')
})

it('compacts long history locally, keeping early constraints, recent pairs and a bounded recovery note', () => {
  const turns = [done('必须使用深蓝', '保留原文'), ...Array.from({ length: 150 }, (_, i) =>
    done(`第${i}步`, '🎨'.repeat(2000))), done('最近', '最后的进度'), current]
  const context = taskContext(turns, { plan: [{ step: '核对', status: 'pending' }], activity: [{ detail: '已找到 T7' }] })
  expect(context.compressed).toBeGreaterThan(100)
  expect(context.input.length).toBeLessThanOrEqual(101)
  const all = JSON.stringify(context.input)
  expect(all).toContain('必须使用深蓝')
  expect(all).toContain('已找到 T7')
  expect(all).not.toContain('\\ud83c')
  expect(Buffer.byteLength(all)).toBeLessThan(65536)
  expect(context.input.slice(-3)).toEqual([
    { role: 'user', content: '最近' }, { role: 'assistant', content: '最后的进度' },
    { role: 'user', content: '继续设计' },
  ])
  expect(turns[1].answer.length).toBe(4000)
})

it('preserves actual turn numbers across failed turns and hands off a readable plan and the latest tool result', () => {
  const turns = [done('第一轮'), { ...done('不可发送'), status: 'error' },
    done('第三轮要求', '一'.repeat(40000)), current]
  const plan = Array.from({ length: 8 }, (_, i) => ({ step: `步骤${i}` + 'x'.repeat(88), status: 'pending' }))
  const activity = Array.from({ length: 12 }, (_, i) => ({ name: 'calculate', detail: `${i} 项 ` + 'x'.repeat(180) }))
  const context = taskContext(turns, { plan, activity, partial: '部分结果'.repeat(800) })
  expect(context.compressed).toBe(2)
  const note = context.input[0].content
  expect(note).toContain('3. 第三轮要求')
  expect(note).not.toContain('不可发送')
  const progress = JSON.parse(note.split('\n').at(-1))
  expect(progress.plan).toEqual(plan)
  expect(progress.activity.at(-1)).toEqual(activity.at(-1))
  expect(progress.partial).toContain('部分结果')
  expect(Buffer.byteLength(JSON.stringify(progress))).toBeLessThanOrEqual(12000)
})

it('binds sealed checkpoints to the account, project and task and recovers a final reply across an interrupted renderer', () => {
  const db = new DatabaseSync(':memory:')
  onTestFinished(() => db.close())
  const storage = {
    encryptString: (s: string) => Buffer.from(s).reverse(),
    decryptString: (b: Buffer) => Buffer.from(b).reverse().toString(),
  }
  const open = (key = 'test-login') => workspaceStorage(db, storage, { origin: 'site', profileId: 'id' }, key)
  const first = open()
  const task = { id: 't', project: 'p', draft: '', turns: [done('历史'), current] }
  first.write({ active: 't', projects: [{ id: 'p', name: 'P' }], tasks: [task] })
  const value = { id: 'run', turn: 2, status: 'running', plan: [{ step: '重要步骤' }] }
  first.checkpoint('p', 't', value)
  expect(open().checkpoint('p', 't')).toEqual(value)
  expect(open('other').checkpoint('p', 't')).toBeNull()
  expect(open().checkpoint('q', 't')).toBeNull()
  expect(open().checkpoint('p', 'b')).toBeNull()
  const bytes = db.prepare('SELECT sealed FROM workspace_agents').get()!.sealed as Uint8Array
  expect(Buffer.from(bytes).toString()).not.toContain('重要步骤')
  expect(() => first.checkpoint('p', 't', { ...value, plan: ['test-login'] })).toThrow()
  expect(first.taskHistory('t')).toEqual(task.turns)
  const copy = first.taskHistory('t')
  copy[1].prompt = 'altered'
  expect(first.taskHistory('t')).toEqual(task.turns)
  first.checkpoint('p', 't', { ...value, status: 'done', completed: '已收到完整结果' })
  const reopened = open()
  expect(reopened.read().tasks[0].turns.at(-1)).toEqual(done(current.prompt, '已收到完整结果'))
  expect(reopened.taskHistory('t').at(-1).answer).toBe('已收到完整结果')
})

it('keeps bounded, encrypted earlier runs attached to their own prompts, without recovery payloads', () => {
  const db = new DatabaseSync(':memory:')
  onTestFinished(() => db.close())
  const crypto = { encryptString: (s: string) => Buffer.from(s).reverse(),
    decryptString: (b: Buffer) => Buffer.from(b).reverse().toString() }
  const open = (key = 'test-login') => workspaceStorage(db, crypto, { origin: 'site', profileId: 'id' }, key)
  const storage = open()
  const task = { id: 't', project: 'p', draft: '', turns: [] as typeof current[] }
  const data = { active: 't', projects: [{ id: 'p', name: 'P' }], tasks: [task] }
  for (let turn = 1; turn <= 70; turn++) {
    task.turns.push(done(`问题${turn}`))
    storage.write(data)
    storage.checkpoint('p', 't', { turn, id: `run${turn}`, mode: 'general',
      status: turn === 66 ? 'running' : 'done', plan: [{ step: '核对步骤' }], activity: [],
      partial: '不显示的片段', completed: '不重复保存的答案' })
  }
  const again = open()
  again.read()
  const visible = again.taskTimeline('p', 't')
  expect(visible.length).toBeGreaterThanOrEqual(60)
  expect(visible.length).toBeLessThanOrEqual(64)
  expect(visible.at(-1)).toMatchObject({ turn: 69, id: 'run69' })
  expect(visible.find((x: { turn: number }) => x.turn === 66).status).toBe('paused')
  expect(JSON.stringify(visible)).not.toMatch(/不显示的片段|不重复保存的答案/)
  expect(again.taskTimeline('other', 't')).toEqual([])
  expect(open('other').taskTimeline('p', 't')).toEqual([])
  task.turns[68] = done('不同的问题')
  again.write(data)
  expect(again.taskTimeline('p', 't').at(-1).turn).toBe(68)
  const entries = db.prepare('SELECT sealed FROM workspace_agents').all()
  expect(entries.length).toBeLessThanOrEqual(65)
  for (const row of entries) expect(Buffer.from(row.sealed as Uint8Array).toString()).not.toContain('核对步骤')
})

it('recovers missing display text once after an interrupted stream without overwriting newer answers', () => {
  const db = new DatabaseSync(':memory:')
  onTestFinished(() => db.close())
  const crypto = { encryptString: (s: string) => Buffer.from(s).reverse(),
    decryptString: (b: Buffer) => Buffer.from(b).reverse().toString() }
  const open = () => workspaceStorage(db, crypto, { origin: 'site', profileId: 'id' }, 'offline-test')
  const storage = open()
  const tasks = ['', '新', '更长版本', '原先', '完成'].map((answer, i) => ({
    id: `t${i}`, project: 'p', draft: '保留草稿', turns: [{ ...current, answer,
      status: i === 4 ? 'done' : i === 1 ? 'error' : 'running' }],
  }))
  const data = { active: 't0', projects: [{ id: 'p', name: '项目' }], tasks }
  storage.write(data)
  for (const task of tasks) storage.checkpoint('p', task.id, {
    turn: 1, status: task.id === 't0' ? 'running' : 'paused', partial: '新增内容',
  })
  for (let i = 0; i < 2; i++) {
    const restored = open().read()
    expect(restored.tasks.map((t: typeof tasks[number]) => t.turns[0].answer)).toEqual([
      '新增内容', '新增内容', '更长版本', '原先', '完成',
    ])
    expect(restored.tasks[0].turns[0].status).toBe('running')
    expect(restored.tasks[1].turns[0].status).toBe('error')
    expect(restored.tasks[0].draft).toBe('保留草稿')
  }
})
