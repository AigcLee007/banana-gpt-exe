// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { TaskSnippets } from './TaskSnippets'
import { taskAssets } from './taskAssets'

it('pages through long tasks and locates the original turn on the last page', () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const entries = taskAssets(Array.from({ length: 101 }, (_, index) => ({
    answer: `\`\`\`ts\n${index}\n\`\`\``, status: 'done', prompt: '', error: '',
  })))
  const locate = vi.fn()
  const host = document.createElement('div')
  const root = createRoot(host)
  const button = (text: string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent === text)!
  act(() => root.render(<TaskSnippets entries={entries} locate={locate} />))
  expect(host.querySelectorAll('option')).toHaveLength(50)
  expect(button('上一页').disabled).toBe(true)
  act(() => button('下一页').click())
  act(() => button('下一页').click())
  expect(host.querySelectorAll('option')).toHaveLength(1)
  expect(button('下一页').disabled).toBe(true)
  expect(host.querySelector('pre')?.textContent).toBe('0')
  button('定位原回复').click()
  expect(locate).toHaveBeenCalledWith('1-1')
  act(() => button('上一页').click())
  expect(host.querySelector('pre')?.textContent).toBe('50')
  act(() => root.unmount())
})
