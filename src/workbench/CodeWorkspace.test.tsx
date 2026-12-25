// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { CodeTerminal, CodeWorkspace } from './CodeWorkspace'
import type { CodeCommand, CodeReview, WorkbenchBridge } from './runtime/contracts'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const scope = { selection: 'project', task: 't', session: 's', writable: true, terminal: true, label: '示例' }
const host = document.createElement('div')
let root: ReturnType<typeof createRoot>
afterEach(() => {
  act(() => root.unmount())
  delete window.workbench
  vi.restoreAllMocks()
})
const data = (commands: CodeCommand[] = []): CodeReview => ({
  commands, changes: [], truncated: false, git: { status: 'none', changes: [], skipped: 0, truncated: false },
})

it('keeps test coverage warnings visible when folded and includes them when copying output as text', async () => {
  const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
  const summary = '复制 2 个文件 · 跳过 1 个文件 · 未发现测试 · 验证范围不完整'
  const review = { refresh: vi.fn(), data: data([{ id: 'm', runId: 'r', program: 'node', args: ['--test'], at: 1,
    status: 'done', stdout: '<b>0</b>\u202e', exitCode: 0, files: 2, skipped: 1, incomplete: true, summary }]) }
  root = createRoot(host)
  act(() => root.render(<CodeTerminal {...{ scope, review }} running={false} progress={null} stop={vi.fn()} />))
  expect(host.querySelector('summary')?.textContent).toContain('退出码 0 · 范围不完整')
  expect(host.querySelector('details')?.dataset.result).toBe('warn')
  expect(host.textContent).toContain(summary)
  expect(host.querySelector('pre b')).toBeNull()
  await act(async () => host.querySelector<HTMLButtonElement>('details button')!.click())
  expect(copy.mock.calls[0][0]).toContain(summary)
  expect(copy.mock.calls[0][0]).toContain('<b>0</b>⟨U+202E⟩')
})

it('only offers verified own files for undo, excludes conflicts, and blocks writes while running', async () => {
  const undoCode = vi.fn().mockResolvedValue([])
  window.workbench = { undoCode } as unknown as WorkbenchBridge
  const review = { refresh: vi.fn(), data: data() }
  for (const status of ['ready', 'unknown', 'conflict', 'undone'] as const) {
    review.data.changes.push({ id: status, path: status, runId: 'r', at: 0, created: false, status,
      diff: '+<script>', added: 1, removed: 0, truncated: false })
  }
  root = createRoot(host)
  const render = (running: boolean) => act(() => root.render(<CodeWorkspace {...{ scope, review, running }} progress={null} />))
  render(true)
  const buttons = () => [...host.querySelectorAll<HTMLButtonElement>('.ats-change-group button')]
  expect(buttons()).toHaveLength(2)
  expect(buttons().every(b => b.disabled)).toBe(true)
  expect(host.querySelector('script')).toBeNull()
  render(false)
  await act(async () => buttons()[0].click())
  expect(undoCode).toHaveBeenCalledWith('s', 't', { selection: 'project', runId: 'r', ids: ['ready'] })
  expect(review.refresh).toHaveBeenCalledOnce()
  expect(host.textContent).toContain('已取消撤销')
})

it('loads a deferred diff on demand by journal ID, keeping file contents out of the request', async () => {
  const codeView = vi.fn().mockResolvedValue({ diff: '-before\n+after', added: 1, removed: 1, truncated: false })
  window.workbench = { codeView } as unknown as WorkbenchBridge
  const review = { refresh: vi.fn(), data: data() }
  review.data.changes.push({ id: 'item', path: 'example.js', runId: 'r', at: 0, created: false, status: 'ready',
    diff: '', deferred: true, added: 1, removed: 1, truncated: false })
  root = createRoot(host)
  await act(async () => root.render(<CodeWorkspace {...{ scope, review }} running={false} progress={null} />))
  expect(codeView).toHaveBeenCalledWith('s', 't', { selection: 'project', kind: 'change', id: 'item' })
  expect(host.querySelector('pre')?.textContent).toContain('+after')
})
