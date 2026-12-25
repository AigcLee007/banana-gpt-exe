// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { TextTimeline } from './TextChat'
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
