// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import type { CodeView, WorkbenchBridge } from './runtime/contracts'
import { CodeBrowser } from './CodeBrowser'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const host = document.createElement('div')
const button = (label: string) => [...host.querySelectorAll('button')].find(
  node => (node.getAttribute('aria-label') ?? node.textContent) === label)!
let root: ReturnType<typeof createRoot>
afterEach(() => {
  act(() => root.unmount())
  delete window.workbench
  vi.restoreAllMocks()
})

it('opens and highlights the actual result page, supports back and forward, and rejects stale search results', async () => {
  const path = 'example.txt'
  const match = { path, line: 3, offsets: [0, 7999], position: 8005, length: 3, excerpt: '🐈\r\n\r\nsum', version: 'v1' }
  let version = 'v1'
  const codeView = vi.fn(async (_session, _task, action: CodeView) => {
    if (action.kind === 'list') return { entries: [{ path, kind: 'file' }], next: null, truncated: false }
    if (action.kind === 'search') return { matches: [match], skipped: 0, truncated: false }
    if (action.kind !== 'read') throw Error('unexpected')
    return { path, version, text: action.offset ? match.excerpt : 'first', next: action.offset ? null : 7999 }
  })
  window.workbench = { codeView } as unknown as WorkbenchBridge
  root = createRoot(host)
  await act(async () => root.render(<CodeBrowser session="session" task="task" selection="project" />))
  const input = host.querySelector('input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Sum')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  const target = () => button('打开 example.txt 第 3 行').click()
  await act(async () => target())
  expect(codeView).toHaveBeenLastCalledWith('session', 'task', { selection: 'project', kind: 'read', path, offset: 7999 })
  expect(host.querySelector('mark')?.textContent).toBe('sum')
  expect(host.textContent).toContain('第 2 页')
  await act(async () => button('上一页').click())
  expect(host.querySelector('pre')?.textContent).toBe('first')
  await act(async () => button('下一页').click())
  expect(host.querySelector('mark')?.textContent).toBe('sum')
  version = 'v2'
  await act(async () => target())
  expect(host.querySelector('pre')).toBeNull()
  expect(host.querySelector('[role=alert]')?.textContent).toContain('文件已变化')
})
