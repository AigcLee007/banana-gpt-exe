// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { conversationMarkdown, ToolSwitch, TextPicker, TextTimeline } from './TextChat'
import type { TaskProgress, TextTask, WorkbenchBridge } from './runtime/contracts'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const answer = '开头\n```ts\nconst value = 1\n```\n结尾\n'
const conversation: TextTask = {
  id: 'task-id', project: 'project-id', draft: '未发草稿',
  turns: [
    { prompt: '第一问\n第二行', answer, error: '', status: 'done' },
    { prompt: '第二问', answer: '部分结果', error: '', status: 'running' },
  ],
}
const host = document.createElement('div')
const button = (text: string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent === text)!
let root: ReturnType<typeof createRoot>
function renderTimeline(onReuse?: (text: string) => void) {
  root = createRoot(host)
  act(() => root.render(<TextTimeline conversation={conversation} onReuse={onReuse} />))
}
afterEach(() => {
  act(() => root.unmount())
  delete window.workbench
  vi.restoreAllMocks()
})

it('restores authorized preferences per account and falls back to the configured model', async () => {
  const select = vi.fn()
  const options = [
    { modelId: 'other', displayName: 'Other', protocol: 'messages' },
    { modelId: 'gpt-default', displayName: 'Default', protocol: 'responses' },
  ]
  window.workbench = { textOptions: vi.fn().mockResolvedValue({ accountId: 'id', mask: '***', options }) } as unknown as WorkbenchBridge
  root = createRoot(host)
  const load = (key: string) => act(async () => root.render(<TextPicker running={false}
    session={key} defaults={{ key, model: 'gpt-default' }} select={select} connect={vi.fn()} />))
  localStorage.setItem('first', 'other')
  localStorage.setItem('second', 'removed')
  localStorage.setItem('second.gpt-default', 'high')
  try {
    await load('first')
    expect(select.mock.calls[0][0].model).toBe('other')
    expect(select.mock.calls[0][0].effort).toBeUndefined()
    await load('second')
    expect(select.mock.calls[1][0]).toMatchObject({ model: 'gpt-default', effort: 'high' })
  } finally {
    for (const key of ['first', 'second', 'second.gpt-default']) localStorage.removeItem(key)
  }
})

it('prefers a tool-capable chat model on first use and respects an explicit choice', async () => {
  const select = vi.fn()
  const rows = { accountId: 'a', mask: '***', options: [
    { modelId: 'plain', displayName: '普通', protocol: 'responses' },
    { modelId: 'gpt-6.3-astra', displayName: '工具', protocol: 'responses' },
  ], agents: [{ modelId: 'gpt-6.3-astra', mode: 'codex' }] }
  window.workbench = { textOptions: vi.fn().mockResolvedValue(rows) } as unknown as WorkbenchBridge
  root = createRoot(host)
  const defaults = { key: 'tools-default', model: 'plain' }
  const load = (session: string) => act(async () => root.render(<TextPicker running={false}
    session={session} defaults={defaults} select={select} connect={vi.fn()} />))
  try {
    await load('a')
    expect(select).toHaveBeenLastCalledWith(expect.objectContaining({ model: 'gpt-6.3-astra', engine: 'codex' }))
    localStorage.setItem(defaults.key, 'plain')
    await load('b')
    expect(select).toHaveBeenLastCalledWith(expect.objectContaining({ model: 'plain' }))
    const switcher = (accountId: string) => act(async () => root.render(<ToolSwitch key={accountId}
      session="b" accountId={accountId} storageKey={defaults.key} select={select} />))
    await switcher('another')
    expect(host.querySelector('button')).toBeNull()
    await switcher('a')
    expect(select).toHaveBeenCalledTimes(2)
    act(() => button('切换到 工具').click())
    expect(select).toHaveBeenLastCalledWith(expect.objectContaining({ model: 'gpt-6.3-astra', effort: 'medium' }))
    expect(localStorage.getItem(defaults.key)).toBe('gpt-6.3-astra')
  } finally {
    localStorage.removeItem(defaults.key)
    localStorage.removeItem(defaults.key + '.gpt-6.3-astra')
  }
})

it('labels model capabilities supplied by the main process and clears a choice when tools are removed', async () => {
  const choice = { model: 'a', label: '甲', protocol: 'responses' as const, engine: 'codex' as const, accountId: 'user', mask: '***' }
  const select = vi.fn()
  const options = {
    accountId: 'user', mask: '***', models: ['a', 'b', 'c', 'd'], preview: ['a'],
    options: ['responses', 'messages', 'gemini', 'responses'].map((protocol, i) =>
      ({ modelId: 'abcd'[i], displayName: '甲乙丙丁'[i], protocol })),
    agents: [{ modelId: 'a', mode: 'codex' }, { modelId: 'b', mode: 'general' }, { modelId: 'c', mode: 'general' }],
  }
  window.workbench = { textOptions: vi.fn().mockResolvedValue(options) } as unknown as WorkbenchBridge
  root = createRoot(host)
  act(() => root.render(<TextPicker running={false} choice={{...choice, preview: true}} session="session" select={select} connect={vi.fn()} />))
  const toggle = () => host.querySelector<HTMLButtonElement>('[data-wb="model"]')!.click()
  await act(async () => toggle())
  for (const label of ['Codex App Server', 'Claude 原生工具', 'Gemini 原生工具', '仅对话', '预览'])
    expect(host.textContent).toContain(label)
  expect(select).not.toHaveBeenCalled()
  await act(async () => toggle())
  options.agents.shift()
  await act(async () => toggle())
  expect(select).toHaveBeenCalledWith(undefined)
})

it('distinguishes a missing core, an agent-only route and account denial from a temporary network failure', async () => {
  const textOptions = vi.fn().mockResolvedValueOnce({ accountId: 'session', mask: '***',
    options: [
      { modelId: 'a', displayName: '甲', protocol: 'responses', coreUnavailable: true },
      { modelId: 'b', displayName: '乙', protocol: 'responses', agentOnly: true },
    ], agents: [{ modelId: 'b', mode: 'codex' }] })
    .mockRejectedValueOnce(Error('FORBIDDEN')).mockRejectedValueOnce(Error('NETWORK_ERROR'))
  window.workbench = { textOptions } as unknown as WorkbenchBridge
  root = createRoot(host)
  act(() => root.render(<TextPicker running={false} session="session" select={vi.fn()} connect={vi.fn()} />))
  const toggle = () => host.querySelector<HTMLButtonElement>('[data-wb="model"]')!.click()
  await act(async () => toggle())
  expect(host.textContent).toContain('核心未就绪')
  expect(host.textContent).toContain('仅智能体')
  await act(async () => toggle())
  await act(async () => toggle())
  expect(host.textContent).toContain('重新连接')
  await act(async () => toggle())
  await act(async () => toggle())
  expect(host.textContent).toContain('重试')
  expect(host.textContent).not.toContain('重新连接')
})

it('shows only actual progress on the matching turn and resumes with explicit confirmation', async () => {
  const progress: TaskProgress = { id: 'run', turn: 2, model: 'new', previousModel: 'old', mode: 'codex', documents: false,
    protocol: 'responses', status: 'paused', requests: 2, inputTokens: 20, outputTokens: 4, compressed: 1,
    receipts: [{ index: 1, at: 1000, model: 'new', http: 200, digest: 'c0dec0dec0dec0de', input: 20, output: 4 },
      { index: 2, at: 2000, model: 'new' }],
    plan: [{ step: '核算', status: 'in_progress' }], activity: [{ name: 'calculate', detail: '6 × 7 = 42' }] }
  const resume = vi.fn()
  const paused: TextTask = { ...conversation, turns: [conversation.turns[0], { ...conversation.turns[1], status: 'error' }] }
  root = createRoot(host)
  act(() => root.render(<TextTimeline conversation={paused} progress={progress} resumeLabel="新模型 · 智能体" onResume={resume} />))
  const turns = host.querySelectorAll('.ats-turn')
  expect(turns[0].textContent).not.toContain('核算')
  for (const text of ['核算', '已暂停', 'old → new', '6 × 7 = 42', '已压缩 1 轮', '2 次请求', '24 token', '新模型', '计费'])
    expect(turns[1].textContent).toContain(text)
  expect(turns[1].textContent).not.toContain('进行中')
  const receipts = turns[1].querySelector('[aria-label="模型请求明细"]')!
  expect(receipts.textContent).toContain('c0dec0dec0dec0de')
  expect(receipts.textContent).toContain('输入 20 · 输出 4')
  expect(receipts.textContent).toContain('未收到响应头')
  expect(resume).not.toHaveBeenCalled()
  act(() => button('继续本轮').click())
  expect(resume).toHaveBeenCalledWith('run')
  act(() => root.render(<TextTimeline conversation={paused} progress={{ ...progress, status: 'done', priorRequests: 3, priorTokens: 18 }} onResume={resume} />))
  expect(button('继续本轮')).toBeUndefined()
  expect(host.textContent).not.toContain('已完成 1')
  expect(host.textContent).toContain('未确认完成')
  expect(host.textContent).not.toContain('进行中')
  expect(host.textContent).toContain('本轮累计 5 次请求')
  expect(host.textContent).toContain('42 token')
})

it('shows real project sources in a normal chat and distinguishes a failed file read', () => {
  const progress: TaskProgress = { id: 'read', turn: 2, model: 'text', mode: 'chat', code: 'read', documents: false,
    protocol: 'responses', status: 'done', requests: 1, inputTokens: 0, outputTokens: 0, compressed: 0, plan: [],
    activity: [{ name: 'read_file', file: 'src/app.ts', detail: '已读 6 个字符' },
      { name: 'read_file', file: 'src/app.ts', detail: '已读 4 个字符' },
      { name: 'read_file', failed: true, detail: '不可用' }] }
  root = createRoot(host)
  act(() => root.render(<TextTimeline conversation={conversation} progress={progress} />))
  expect(host.textContent).toContain('已读 1 个文件')
  expect(host.textContent).toContain('src/app.ts')
  expect(host.textContent).not.toContain('授权已结束')
  act(() => root.render(<TextTimeline conversation={conversation} progress={{ ...progress, activity: progress.activity.slice(-1) }} />))
  expect(host.textContent).toContain('未读到文件')
})

it('copies the complete original reply including folded code and skips streaming replies', async () => {
  const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
  renderTimeline()
  expect(host.querySelectorAll('.ats-turn-actions button')).toHaveLength(1)
  expect(host.querySelector('details')?.open).toBe(false)
  await act(async () => button('复制回复').click())
  expect(copy).toHaveBeenCalledWith(answer)
  expect(button('已复制')).toBeDefined()
})

it('shows earlier tool traces as collapsed, read-only records without a resume action', () => {
  const archived: TaskProgress = { id: 'prior', turn: 1, model: '以前的模型', mode: 'general', documents: true,
    protocol: 'messages', status: 'paused', requests: 2, inputTokens: 7, outputTokens: 5, compressed: 0,
    plan: [{ step: '检查字数', status: 'in_progress' }], activity: [{ name: 'inspect_text', detail: '3 个字符' }] }
  root = createRoot(host)
  act(() => root.render(<TextTimeline conversation={conversation} timeline={[archived]} onResume={vi.fn()} resumeLabel="新模型" />))
  const record = host.querySelector<HTMLDetailsElement>('.ats-turn .ats-past-run')!
  expect(record.open).toBe(false)
  expect(record.querySelector('summary')?.textContent).toContain('以前的模型')
  expect(record.textContent).toContain('3 个字符')
  expect(record.textContent).toContain('检查字数')
  expect(button('继续本轮')).toBeUndefined()
  expect(host.querySelectorAll('.ats-turn')[1].textContent).not.toContain('以前的模型')
})

it('reports denied clipboard access', async () => {
  vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error())
  renderTimeline()
  await act(async () => button('复制回复').click())
  expect(button('请手动复制')).toBeDefined()
})

it('hands only the selected prompt to the draft editor, preserving line breaks', () => {
  const reuse = vi.fn()
  renderTimeline(reuse)
  button('复用提问').click()
  expect(reuse.mock.calls).toEqual([['第一问\n第二行']])
  expect(conversation.draft).toBe('未发草稿')
})

it('exports only visible prompts and answers in order with incomplete status', () => {
  const md = conversationMarkdown({ ...conversation, turns: [...conversation.turns,
    { prompt: '第三问', answer: '', status: 'error', error: '诊断详情' },
  ] })
  expect(md).toContain(answer)
  expect(md).toMatch(/第一问[^]*第二问[^]*回复中[^]*部分结果[^]*第三问[^]*未完成/)
  expect(md).not.toMatch(/诊断详情|未发草稿|task-id|project-id/)
})

it('downloads a Markdown file using a generated local URL', () => {
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  renderTimeline()
  button('导出 Markdown').click()
  const anchor = click.mock.instances[0] as unknown as HTMLAnchorElement
  expect(anchor.href).toMatch(/^blob:/)
  expect(anchor.download).toMatch(/^艾特智绘对话-\d+\.md$/)
})

function search(query: string) {
  const input = host.querySelector('input')!
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, query)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  return input
}

it('finds folded code case-insensitively, cycles through turns and clears the selection', () => {
  renderTimeline()
  search(' VALUE ')
  expect(host.querySelector('details')?.open).toBe(true)
  const selected = () => host.querySelector('[data-match] .ats-prompt')?.textContent
  search('问')
  expect(selected()).toBe('第一问\n第二行')
  const next = host.querySelector<HTMLButtonElement>('[aria-label="下一个匹配轮次"]')!
  act(() => next.click())
  expect(selected()).toBe('第二问')
  act(() => next.click())
  expect(selected()).toBe('第一问\n第二行')
  search('未发草稿')
  expect(host.textContent).toContain('无匹配')
  search('')
  expect(selected()).toBeUndefined()
  expect(host.querySelectorAll('.ats-turn')).toHaveLength(2)
})

it('clears search at the first turn and resumes following streamed text only after jumping to latest', () => {
  renderTimeline()
  const first = vi.spyOn(host.querySelector('.ats-turn')!, 'scrollIntoView')
  const last = vi.spyOn(host.lastElementChild!, 'scrollIntoView')
  const input = search('部分结果')
  act(() => button('首轮').click())
  expect(input.value).toBe('')
  expect(first).toHaveBeenCalledWith({ block: 'start' })
  const stream = () => act(() => root.render(<TextTimeline conversation={{ ...conversation }} />))
  stream()
  expect(last).not.toHaveBeenCalled()
  act(() => button('最新').click())
  expect(last).toHaveBeenCalledWith({ block: 'end' })
  stream()
  expect(last).toHaveBeenLastCalledWith({ block: 'nearest' })
})
