// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ImageModelLineCard from './ImageModelLineCard'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const mounted: { root: ReturnType<typeof createRoot>; node: HTMLDivElement }[] = []
afterEach(() => { for (const { root, node } of mounted.splice(0)) { act(() => root.unmount()); node.remove() } })

describe('compact image line card', () => {
  it('requests separate details without changing selection, and keeps facts in one row', () => {
    const node = document.createElement('div'); document.body.append(node)
    const root = createRoot(node); mounted.push({ root, node })
    const select = vi.fn(), details = vi.fn()
    act(() => root.render(<ImageModelLineCard model="seedream-v5.5" label="自定义线路名称" imageSize="2K" selected={false} remembered onSelect={select} onDetails={details} />))
    const info = node.querySelector<HTMLButtonElement>('[data-line-details]')!
    expect(info).not.toBeNull()
    act(() => info.click())
    expect(details).toHaveBeenCalledExactlyOnceWith('seedream-v5.5')
    expect(select).not.toHaveBeenCalled()
    expect(node.querySelector('dl')).toBeNull()
    expect(node.textContent).not.toContain('当前 2K')
    expect(node.querySelector('.imlc-summary')?.textContent).toBe('1K / 1.5K / 2K · 最多10张参考图')
    expect(node.textContent).toContain('参考图 0.6 💎/张')
    expect(node.querySelector('[data-line-name]')?.textContent).toContain('上次使用')
    expect(node.querySelector('[role="radio"] button')).toBeNull()
    act(() => node.querySelector<HTMLButtonElement>('[role="radio"]')!.click())
    expect(select).toHaveBeenCalledExactlyOnceWith('seedream-v5.5')
  })

  it('does not reserve empty billing rows or a footer for ordinary lines', () => {
    const node = document.createElement('div'); document.body.append(node)
    const root = createRoot(node); mounted.push({ root, node })
    act(() => root.render(<ImageModelLineCard model="gpt-image-2" label="特价线路" imageSize="2K" onDetails={vi.fn()} />))
    expect(node.querySelector('.imlc-secondary')).toBeNull()
    expect(node.querySelector('.imlc-footer')).toBeNull()
    expect(node.textContent).toContain('3.7 💎/图')
    expect(node.querySelector('[role="radio"]')).toBeNull()
  })
})
