// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { hasDesktopWork } from '../lib/desktopWorkActivity'
import { restoreWorkspace, textInput, useTextWorkspace } from './useTextWorkspace'
import type { WorkbenchBridge } from './runtime/contracts'

vi.mock('../store', () => ({ useStore: { getState: () => ({ settings: { profiles: [] } }) } }))

it('restores partial text once but never sends interrupted or stopped turns', () => {
  const saved = restoreWorkspace(null)
  saved.tasks[0].turns = [
    { prompt: 'first', answer: 'yes', status: 'done', error: '' },
    { prompt: 'stop', answer: 'ignore', status: 'error', error: '已停止生成。' },
    { prompt: 'lost', answer: 'partial', status: 'running', error: '' },
  ]
  const result = restoreWorkspace(saved)
  expect(restoreWorkspace(result)).toEqual(result)
  expect(result.tasks[0].turns[2]).toMatchObject({ status: 'error', answer: 'partial', error: '上次请求已中断' })
  expect(textInput(result.tasks[0], 'new')).toEqual([
    { role: 'user', content: 'first' }, { role: 'assistant', content: 'yes' }, { role: 'user', content: 'new' },
  ])
})

let state: ReturnType<typeof useTextWorkspace>
function Probe() { state = useTextWorkspace(0, '', () => {}); return null }
const choice = { accountId: 'session', model: 'gpt-6-astra' as const, label: 'Astra', mask: '****' }
async function mount() {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const saveWorkspace = vi.fn().mockResolvedValue(undefined)
  const submitAgentText = vi.fn()
  window.workbench = { connectionStatus: async () => ({ persistent: true, mask: '****' }),
    openWorkspace: async () => ({ session: 'local', data: null }), saveWorkspace, submitAgentText } as unknown as WorkbenchBridge
  const root = createRoot(document.createElement('div'))
  await act(async () => root.render(createElement(Probe)))
  return { root, saveWorkspace, submitAgentText }
}
afterEach(() => { delete window.workbench })

it('does not send if the pre-submit snapshot cannot be saved', async () => {
  const { root, saveWorkspace, submitAgentText } = await mount()
  await act(async () => state.draft('保留输入'))
  saveWorkspace.mockRejectedValueOnce(Error('storage'))
  await act(async () => state.send(choice))
  expect(state.warning).toContain('未保存')
  expect(state.active).toMatchObject({ draft: '保留输入', turns: [] })
  expect(submitAgentText).not.toHaveBeenCalled()
  expect(hasDesktopWork()).toBe(false)
  act(() => root.unmount())
})

it('keeps the updater busy during a background turn and only updates its original task', async () => {
  const { root, submitAgentText } = await mount()
  let finish!: (value: { text: string }) => void
  submitAgentText.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  const id = state.active!.id
  await act(async () => state.draft('第一项'))
  let pending!: Promise<void>
  await act(async () => { pending = state.send(choice) })
  await act(async () => state.create('p2', '第二个项目'))
  await act(async () => state.draft('第二项'))
  expect(hasDesktopWork()).toBe(true)
  await act(async () => { finish({ text: '第一项答复' }); await pending })
  expect(hasDesktopWork()).toBe(false)
  expect(state.active).toMatchObject({ draft: '第二项', turns: [] })
  await act(async () => state.select(id))
  expect(state.active!.turns[0]).toMatchObject({ answer: '第一项答复', status: 'done' })
  act(() => root.unmount())
})
