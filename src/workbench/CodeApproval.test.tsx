// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { ApprovalDialog, commandText, displayedText } from './CodeApproval'
import { allowRepair, CodeWorkspace, repairTemplate } from './CodeWorkspace'
import type { CodeApproval, WorkbenchBridge } from './runtime/contracts'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const scope = { label: '代码', task: 't', session: 's', selection: 'a', writable: true, terminal: true }
const action: CodeApproval = {
  label: scope.label, kind: 'command', program: 'node', args: ['--test', 'src/a b.test.js'],
  timeoutMs: 15000, files: 4, skipped: 2, runId: 'run', approvalId: 'approval', expires: Date.now() + 60000,
}
const host = document.createElement('div')
let root: ReturnType<typeof createRoot> | undefined
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host.remove()
  delete window.workbench
  vi.restoreAllMocks()
})

it('requires a current edit grant and both capabilities when a test repair draft is restored or extended', () => {
  const edit = { selection: 'a', access: 'edit' as const }
  expect(allowRepair('一般提问')).toBe(true)
  expect(allowRepair(repairTemplate)).toBe(false)
  expect(allowRepair(`  ${repairTemplate}\n也检查减法`, scope)).toBe(false)
  expect(allowRepair(repairTemplate, scope, { ...edit, access: 'read' })).toBe(false)
  expect(allowRepair(repairTemplate, scope, { ...edit, selection: 'b' })).toBe(false)
  expect(allowRepair(repairTemplate, { ...scope, writable: false }, edit)).toBe(false)
  expect(allowRepair(repairTemplate, { ...scope, terminal: false }, edit)).toBe(false)
  expect(allowRepair(repairTemplate, scope, edit)).toBe(true)
})

it('displays the current step, limits and billing uncertainty and submits at most one decision', async () => {
  const codeDecision = vi.fn().mockResolvedValue(true)
  window.workbench = { codeDecision } as unknown as WorkbenchBridge
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(<ApprovalDialog session="s" task="t" action={action} stop={vi.fn()} step="运行测试定位失败" />))
  const dialog = host.querySelector('dialog')!
  expect(document.activeElement).toBe(host.querySelector('h2'))
  for (const text of ['运行测试定位失败', '价格未知', '复制 4 个文件', '跳过 2 个', '15 秒', 'node_modules', '--preserve-symlinks-main'])
    expect(dialog.textContent).toContain(text)
  expect(commandText(action)).toBe('node --test --test-isolation=none "src/a b.test.js"')
  expect(displayedText('+\ufeffline')).toBe('+⟨U+FEFF⟩line')
  const allow = [...dialog.querySelectorAll('button')].find(button => button.textContent === '允许本次')!
  await act(async () => { allow.click(); allow.click(); dialog.dispatchEvent(new Event('cancel', { cancelable: true })) })
  expect(codeDecision.mock.calls).toEqual([['s', 't', { runId: 'run', approvalId: 'approval', decision: 'accept' }]])
})

it('declines on Escape and gives a concrete explanation when no step was supplied', async () => {
  const codeDecision = vi.fn().mockResolvedValue(true)
  window.workbench = { codeDecision } as unknown as WorkbenchBridge
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(<ApprovalDialog session="s" task="t" action={action} stop={vi.fn()} />))
  expect(host.textContent).toContain('运行项目测试')
  await act(async () => { host.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true })) })
  expect(codeDecision.mock.calls[0][2].decision).toBe('decline')
})

it('distinguishes local confirmations from model-initiated operations', () => {
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(<ApprovalDialog session="s" task="t" action={{ ...action, local: true }} stop={vi.fn()} />))
  expect(host.textContent).toContain('本机手动操作')
  expect(host.textContent).toContain('不向模型发送')
  expect(host.textContent).not.toContain('价格未知')
})

it('opens review from the task even when the file browser was left open, and discloses inferred Git counts', async () => {
  window.workbench = { codeView: vi.fn().mockResolvedValue({ entries: [], next: null, truncated: false }) } as unknown as WorkbenchBridge
  const review = { refresh: vi.fn(), data: { changes: [], commands: [], truncated: false,
    git: { status: 'ready' as const, skipped: 0, truncated: false, changes: [
      { kind: 'unstaged' as const, status: 'M' as const, path: 'a.ts', added: 1, removed: 1, truncated: false,
        diff: '-1\n+2', eolInferred: true, rawAdded: 4, rawRemoved: 4 },
    ] } } }
  root = createRoot(host)
  const render = (reviewNonce: number) => root!.render(<CodeWorkspace scope={scope} review={review}
    running={false} progress={null} reviewNonce={reviewNonce} />)
  act(() => render(0))
  await act(async () => { [...host.querySelectorAll('button')].find(b => b.textContent === '浏览文件')!.click() })
  expect(host.querySelector('[aria-label="项目文件"]')).toBeTruthy()
  act(() => render(1))
  expect(host.querySelector('[aria-label="工作台修改"]')).toBeTruthy()
  const card = host.querySelector('details')!
  act(() => { card.open = true; card.dispatchEvent(new Event('toggle')) })
  expect(host.textContent).toContain('计入换行变化时为 +4 −4')
})
