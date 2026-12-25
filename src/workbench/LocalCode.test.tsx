// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { hasDesktopWork } from '../lib/desktopWorkActivity'
import { LocalEditor, LocalTerminal, useLocalCode } from './LocalCode'
import type { LocalProgress, LocalResult, WorkbenchBridge } from './runtime/contracts'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const scope = { selection: 'project', task: 't', session: 's', writable: true, terminal: true, label: '示例' }
const host = document.createElement('div')
let root: ReturnType<typeof createRoot>
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  delete window.workbench
  vi.restoreAllMocks()
})

it('keeps output, stop and update blocking bound to one manual operation and hides stale events after switching', async () => {
  let hook!: ReturnType<typeof useLocalCode>
  const refresh = vi.fn()
  let emit!: (state: LocalProgress) => void
  let finish!: (result: LocalResult) => void
  const runLocalCode = vi.fn((_s, _t, _request, progress) => {
    emit = progress
    return new Promise<LocalResult>(resolve => { finish = resolve })
  })
  const stopLocalCode = vi.fn().mockResolvedValue(true)
  window.workbench = { runLocalCode, stopLocalCode } as unknown as WorkbenchBridge
  function Demo({ selection }: { selection: string }) {
    hook = useLocalCode({ ...scope, selection }, refresh)
    return <LocalTerminal manual={hook} disabled={false} />
  }
  root = createRoot(host)
  act(() => root.render(<Demo selection={scope.selection} />))
  act(() => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  const { localId } = runLocalCode.mock.calls[0][2]
  expect(runLocalCode.mock.calls[0][2]).toEqual({ kind: 'test', path: '', selection: scope.selection, localId })
  expect(hasDesktopWork()).toBe(true)
  expect(hook.busy).toBe(true)
  await act(async () => { await hook.run({ kind: 'check', path: 'example.js' }) })
  expect(runLocalCode).toHaveBeenCalledOnce()
  act(() => hook.stop())
  expect(stopLocalCode).toHaveBeenCalledWith('s', 't', { selection: scope.selection, localId })
  act(() => root.render(<Demo selection="new" />))
  await act(async () => {
    emit({ liveCommand: { id: 'm', runId: 'old', program: 'node', args: [], at: 1, stdout: 'private', stderr: '' } })
    finish({ failed: true, detail: 'previous task' })
  })
  expect(hasDesktopWork()).toBe(false)
  expect(hook.busy).toBe(false)
  expect(hook.progress?.liveCommand).toBeUndefined()
  expect(host.textContent).not.toContain('previous task')
  expect(refresh).not.toHaveBeenCalled()
})

it('sends a versioned whole-file edit for review and keeps the editor contents on rejection', async () => {
  const run = vi.fn().mockResolvedValueOnce({ failed: true, detail: '已拒绝' }).mockResolvedValue({ failed: false, detail: '已写入' })
  const saved = vi.fn()
  const file = { version: 'v1', path: 'sum.js', text: '1\r\n2\r\n', next: null }
  document.body.append(host)
  root = createRoot(host)
  act(() => root.render(<LocalEditor file={file} run={run} close={vi.fn()} saved={saved} />))
  const field = host.querySelector('textarea')!
  const submit = host.querySelector<HTMLButtonElement>('[type=submit]')!
  expect(submit.disabled).toBe(true)
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, '1\n3\n')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => submit.click())
  expect(run).toHaveBeenCalledWith({ version: 'v1', path: 'sum.js', kind: 'edit', text: '1\n3\n' })
  expect(saved).not.toHaveBeenCalled()
  expect(field.value).toBe('1\n3\n')
  expect(host.textContent).toContain('已拒绝')
  await act(async () => submit.click())
  expect(saved).toHaveBeenCalledWith('sum.js')
})
