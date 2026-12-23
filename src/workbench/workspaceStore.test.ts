// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { create } from 'zustand'
import { useStore } from '../store'
import { draftKey, useWorkbenchDraft } from './workspaceStore'

vi.mock('../store', () => ({
  useStore: create(() => ({
    settings: { activeProfileId: 'a', apiKey: 'private-value', baseUrl: 'https://example.test', profiles: [] },
  })),
}))

let root: ReturnType<typeof createRoot>
let draft: ReturnType<typeof useWorkbenchDraft>
function Probe({ enabled }: { enabled: boolean }) {
  draft = useWorkbenchDraft(enabled)
  return null
}
function mount(enabled = true) {
  root = createRoot(document.createElement('div'))
  act(() => root.render(createElement(Probe, { enabled })))
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  sessionStorage.clear()
  mount()
})
afterEach(() => {
  act(() => root.unmount())
  vi.restoreAllMocks()
})

it('同名任务不会串草稿', () => {
  expect(draftKey('a/b', 'c')).not.toEqual(draftKey('a', 'b/c'))
  expect(draftKey('p', 't1')).not.toEqual(draftKey('p', 't2'))
})

it('刷新恢复，关闭工作台时不读取，转交后清空', () => {
  act(() => draft[1]('草稿'))
  act(() => root.unmount())
  mount(false)
  expect(draft[0]).toBe('')
  act(() => root.unmount())
  mount()
  expect(draft[0]).toBe('草稿')
  act(() => draft[1](''))
  expect(sessionStorage.length).toBe(0)
})

it.each(['activeProfileId', 'baseUrl', 'apiKey'] as const)('更换 %s 清空当前草稿', field => {
  act(() => draft[1]('草稿'))
  act(() => useStore.setState(({ settings }) => ({ settings: { ...settings, [field]: settings[field] + '2' } })))
  expect(draft[0]).toBe('')
  expect(sessionStorage.length).toBe(0)
})

it('含密钥的输入仅保留在内存', () => {
  act(() => draft[1]('草稿'))
  const secret = '测试 ' + useStore.getState().settings.apiKey
  act(() => draft[1](secret))
  expect(draft[0]).toBe(secret)
  expect(sessionStorage.length).toBe(0)
})

it('存储不可用仍可编辑', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Quota') })
  act(() => draft[1]('草稿'))
  expect(draft[0]).toBe('草稿')
})
