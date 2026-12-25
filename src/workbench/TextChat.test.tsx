// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { conversationMarkdown, TextTimeline } from './TextChat'
import type { TextTask } from './runtime/contracts'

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
  vi.restoreAllMocks()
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
