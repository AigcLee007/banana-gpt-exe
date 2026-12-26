// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { ProjectTree } from './ProjectTree'
import type { WorkspaceData } from './runtime/contracts'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const host = document.createElement('div')
document.body.append(host)
let root: ReturnType<typeof createRoot>
const button = (text: string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent === text || b.getAttribute('aria-label') === text)!
const click = (text: string) => act(() => button(text).click())
function type(value: string) {
  const input = host.querySelector('input')!
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
function render(folders?: ReadonlyMap<string, string>) {
  root = createRoot(host)
  const data: WorkspaceData = {
    active: '1',
    projects: [{ id: 'a', name: '图片' }, { id: 'b', name: 'Video' }, { id: 'c', name: 'Studio', archived: true }],
    tasks: [
      { id: '1', project: 'a', draft: 'abc', turns: [], title: '海报' },
      { id: '2', project: 'b', draft: '', turns: [{ prompt: 'MV 开头', status: 'done', answer: '好', error: '' }] },
      { id: '3', project: 'b', draft: '', turns: [{ prompt: '结尾', status: 'running', answer: '', error: '' }], opened: 5 },
      { id: '4', project: 'a', draft: '', turns: [], archived: true, title: '旧海报' },
    ],
  }
  const handlers = { select: vi.fn(), create: vi.fn(), rename: vi.fn(), archive: vi.fn(), projectAction: vi.fn() }
  act(() => root.render(<ProjectTree data={data} folders={folders} {...handlers} />))
  return handlers
}
afterEach(() => { act(() => root.unmount()) })

it('distinguishes unlinked groups from folders and opens the most recent task by clicking a folder', () => {
  const { select } = render(new Map([['b', '本机视频']]))
  const [local, folder] = host.querySelectorAll<HTMLButtonElement>('.ats-project .ats-n')
  expect(local.title).toContain('未关联文件夹')
  expect(local.querySelector('i')?.dataset.i).toBe('desk')
  expect(folder.title).toBe('Video · 本机文件夹 本机视频')
  act(() => folder.click())
  expect(select).toHaveBeenCalledWith('3')
  click('搜索')
  type('本机视频')
  expect(host.textContent).toContain('Video')
  expect(host.textContent).not.toContain('海报')
})

it('searches archives separately and only restores the selected entity', () => {
  const { archive, projectAction } = render()
  click('已归档（2）')
  type('studio')
  expect(host.textContent).not.toContain('旧海报')
  click('恢复项目Studio')
  expect(projectAction).toHaveBeenCalledWith('c', 'restore')
  type('不存在')
  expect(host.textContent).toContain('没有匹配的归档')
  type('图片')
  expect(host.textContent).not.toContain('Studio')
  click('恢复图片 · 旧海报')
  expect(archive).toHaveBeenCalledWith('4', false)
  click('已归档（2）')
  click('已归档（2）')
  expect(host.textContent).toContain('Studio')
})

it('summarizes non-archived tasks and shows matches alongside totals', () => {
  render()
  const counts = () => host.querySelectorAll<HTMLElement>('.ats-tree-count')
  expect(counts()[0].title).toBe('1 个任务，1 个草稿，0 个回复中')
  expect(counts()[1].title).toBe('2 个任务，0 个草稿，1 个回复中')
  click('搜索')
  type('mv')
  expect(counts()[0].textContent).toBe('1/2')
  expect(counts()[0].title).toContain('1 个回复中，匹配 1 个')
})

it('expands and collapses all groups with independent state for results', () => {
  render()
  const count = () => host.querySelectorAll('.ats-task-row').length
  click('展开全部')
  expect(count()).toBe(3)
  click('搜索')
  type('mv')
  click('收起全部')
  expect(count()).toBe(0)
  click('退出搜索')
  expect(count()).toBe(3)
  click('收起全部')
  expect(count()).toBe(0)
})

it('combines draft or answer filters with title search and clears them on exit', () => {
  render()
  click('搜索')
  click('草稿')
  expect(host.textContent).toContain('海报')
  expect(host.textContent).not.toContain('Video')
  type('mv')
  expect(host.textContent).toContain('没有匹配')
  click('有回复')
  type('')
  expect(host.textContent).toContain('MV 开头')
  expect(host.textContent).not.toContain('结尾')
  expect(host.textContent).not.toContain('海报')
  click('退出搜索')
  expect(host.textContent).toContain('海报')
})

it('finds collapsed task titles, protects hidden running tasks and restores the tree on Escape', () => {
  render()
  click('搜索')
  type(' mv ')
  expect(host.textContent).toContain('MV 开头')
  expect(host.textContent).not.toContain('结尾')
  click('项目操作Video')
  expect(button('归档项目').title).toContain('停止')
  type('video')
  expect(host.textContent).toContain('结尾')
  type('旧海报')
  expect(host.textContent).toContain('没有匹配')
  act(() => { host.querySelector('input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
  expect(host.textContent).not.toContain('MV 开头')
  expect(host.textContent).toContain('海报')
})

it('finds draft and answer contents, then opens the first result on Enter', () => {
  const handlers = render()
  click('搜索')
  type('ABC')
  expect(host.textContent).toContain('海报')
  type('好')
  expect(host.textContent).toContain('MV 开头')
  act(() => { host.querySelector('input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
  expect(handlers.select).toHaveBeenCalledWith('2')
  expect(host.querySelector('input')).toBeNull()
})
