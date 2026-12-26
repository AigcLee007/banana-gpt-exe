// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DraftActions, DialogueActions } from './DialogueActions'
import { TextTimeline } from './TextChat'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const host = document.createElement('div')
const append = vi.fn(), create = vi.fn()
const button = (text: string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent === text)!
let root: ReturnType<typeof createRoot>
beforeEach(() => {
  document.body.append(host)
  root = createRoot(host)
  act(() => root.render(<><DraftActions draft="一片海" create={create} /><DialogueActions draft="一片海" append={append} create={create} /></>))
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.clearAllMocks()
  vi.restoreAllMocks()
})
async function attach(file: File) {
  const input = host.querySelector('input')!
  Object.defineProperty(input, 'files', { configurable: true, value: [file] })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
}
it('keeps previews local and adds only selected text, without file metadata', async () => {
  await attach(new File(['私密\r\n摘录\n尾注'], 'notes.md'))
  const area = host.querySelector('textarea')!
  expect(button('加入选段到草稿').disabled).toBe(true)
  act(() => {
    area.focus()
    area.setSelectionRange(3, 5)
    area.dispatchEvent(new Event('mouseup', { bubbles: true }))
  })
  expect(append).not.toHaveBeenCalled()
  act(() => button('加入选段到草稿').click())
  expect(append.mock.calls).toEqual([['摘录']])
  expect(host.querySelector('dialog')).toBeNull()
  expect(create).not.toHaveBeenCalled()
})
it.each([new File(['\0bad'], 'bad.txt'), new File(['bad'], 'bad.pdf'), new File([new Uint8Array(1048577)], 'big.txt')])('rejects invalid attachments and allows cancellation', async file => {
  await attach(file)
  expect(host.querySelector('[role=alert]')).toBeTruthy()
  act(() => button('取消').click())
  expect(host.querySelector('dialog')).toBeNull()
  expect(append).not.toHaveBeenCalled()
  expect(create).not.toHaveBeenCalled()
})
it('transfers a decoded image only on explicit choice, releasing the preview', async () => {
  const revoke = vi.spyOn(URL, 'revokeObjectURL')
  const file = new File(['test'], 'test.png', { type: 'image/png' })
  await attach(file)
  const image = host.querySelector('img')!
  act(() => { image.dispatchEvent(new Event('load')) })
  expect(create).not.toHaveBeenCalled()
  act(() => button('用作视频首帧').click())
  expect(create.mock.calls).toEqual([['video', '一片海', file]])
  expect(revoke).toHaveBeenCalledWith(image.src)
  expect(append).not.toHaveBeenCalled()
})
it('transfers drafts or completed answers, excluding partial replies', () => {
  button('草稿转视频').click()
  act(() => root.render(<TextTimeline conversation={{ id: 'a', project: 'b', draft: '', turns: [
    { prompt: 'p', answer: '海潮', status: 'done', error: '' },
    { prompt: 'q', answer: '失败', status: 'error', error: '失败' },
    { prompt: 'r', answer: '部分', status: 'running', error: '' },
  ] }} onCreate={create} />))
  expect(Array.from(host.querySelectorAll('button')).filter(b => b.textContent?.startsWith('回复转'))).toHaveLength(2)
  button('回复转图片').click()
  expect(create.mock.calls).toEqual([['video', '一片海'], ['image', '海潮']])
})
