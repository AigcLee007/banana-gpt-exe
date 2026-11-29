// @vitest-environment happy-dom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { ImageModelPickerContent } from './ImageModelPicker'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('model browsing while inspecting line details', () => {
  it('keeps the model column usable and resets details when a family is chosen again', () => {
    const select = vi.fn()
    function Harness() {
      const [familyId, setFamilyId] = useState('gpt-image-2')
      return <ImageModelPickerContent value="gpt-image-2" familyId={familyId} imageSize="2K" onChange={select} onFamilyChange={setFamilyId} />
    }
    const node = document.createElement('div'); document.body.append(node)
    const root = createRoot(node)
    try {
      act(() => root.render(<Harness />))
      act(() => node.querySelector<HTMLButtonElement>('[data-line-details="gpt-image-2-official"]')!.click())
      expect(node.querySelector('[data-line-detail-page]')).not.toBeNull()
      expect(node.querySelectorAll('[data-family-id]')).toHaveLength(7)
      act(() => node.querySelector<HTMLButtonElement>('[data-family-id="gpt-image-2"]')!.click())
      expect(node.querySelector('[data-line-detail-page]')).toBeNull()
      expect(node.querySelectorAll('[role="radio"]')).toHaveLength(4)
      act(() => node.querySelector<HTMLButtonElement>('[data-line-details="gpt-image-2-official"]')!.click())
      act(() => node.querySelector<HTMLButtonElement>('[data-family-id="seedream-v5.5"]')!.click())
      expect(node.querySelector('[data-line-detail-page]')).toBeNull()
      expect(node.querySelectorAll('[role="radio"]')).toHaveLength(2)
      expect(select).not.toHaveBeenCalled()
    } finally { act(() => root.unmount()); node.remove() }
  })
})
