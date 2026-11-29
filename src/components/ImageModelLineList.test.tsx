// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ImageModelLineList from './ImageModelLineList'
import { getImageModelFamily } from '../lib/imageModelSelection'
import { renderToStaticMarkup } from 'react-dom/server'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const mounted: { root: ReturnType<typeof createRoot>; node: HTMLDivElement }[] = []
afterEach(() => { for (const { root, node } of mounted.splice(0)) { act(() => root.unmount()); node.remove() } })

function mount(scope: 'gallery' | 'agent' = 'gallery') {
  const node = document.createElement('div'); document.body.append(node)
  const root = createRoot(node); mounted.push({ root, node })
  const select = vi.fn()
  act(() => root.render(<ImageModelLineList family={getImageModelFamily('gpt-image-2.6-sunburst')!}
    value="gpt-image-2.6-sunburst" imageSize="2K" scope={scope} onSelect={select} />))
  return { node, select }
}

describe('line list and independent detail page', () => {
  it('replaces the right list with details and returns to the prior scroll and info focus', () => {
    const { node, select } = mount()
    const list = node.querySelector<HTMLElement>('[data-line-list]')!
    list.scrollTop = 127
    const info = node.querySelector<HTMLButtonElement>('[data-line-details="gpt-image-2.6-sunburst-1k"]')!
    act(() => info.click())
    expect(select).not.toHaveBeenCalled()
    expect(node.querySelector('[role="radiogroup"]')).toBeNull()
    expect(node.querySelector('[data-line-detail-page]')?.textContent).toContain('SVG 仅支持无参考图')
    expect(node.querySelector<HTMLElement>('[data-line-detail-page]')?.tabIndex).toBe(0)
    expect(document.activeElement?.getAttribute('data-return-lines')).not.toBeNull()
    act(() => node.querySelector<HTMLButtonElement>('[data-return-lines]')!.click())
    expect(node.querySelectorAll('[role="radio"]')).toHaveLength(5)
    expect(node.querySelector<HTMLElement>('[data-line-list]')!.scrollTop).toBe(127)
    expect(document.activeElement?.getAttribute('data-line-details')).toBe('gpt-image-2.6-sunburst-1k')
  })

  it('states the effective family price tier when browsing from an unsupported size', () => {
    for (const [model, imageSize] of [['seedream-v5.5', '4K'], ['nano-banana-pro', '1.5K']] as const) {
      const html = renderToStaticMarkup(<ImageModelLineList family={getImageModelFamily(model)!} imageSize={imageSize} />)
      expect(html).toContain('计价规格：2K')
      expect(html).not.toContain(`当前规格：${imageSize}`)
    }
  })

  it('Escape returns from Agent details without selecting a line', () => {
    const { node, select } = mount('agent')
    act(() => node.querySelector<HTMLButtonElement>('[data-line-details="gpt-image-2.6-sunburst-1k"]')!.click())
    expect(node.querySelector('dl')?.textContent).toContain('Agent 模式只能输出位图格式')
    act(() => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(node.querySelector('[data-line-detail-page]')).toBeNull()
    expect(select).not.toHaveBeenCalled()
  })
})
