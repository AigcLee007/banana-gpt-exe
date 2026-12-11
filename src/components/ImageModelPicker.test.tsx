import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import ImageModelPicker, { ImageModelPickerContent } from './ImageModelPicker'

function renderPanel(model = 'gemini-3-pro-image-preview', imageSize: '1K' | '2K' | '4K' = '2K') {
  return renderToStaticMarkup(<ImageModelPickerContent
    value={model} familyId="nano-banana-pro" imageSize={imageSize}
    onFamilyChange={vi.fn()} onChange={vi.fn()}
  />)
}

describe('image model picker', () => {
  it('shows the confirmed Midjourney image and group prices without obsolete quality lines', () => {
    const html = renderToStaticMarkup(<ImageModelPickerContent value="Midjourney v8.2-Low" familyId="midjourney-v82" imageSize="2K" onFamilyChange={vi.fn()} onChange={vi.fn()} />)
    for (const text of ['12 💎/组', '8 💎/组', '折合 3 💎/图', '折合 2 💎/图', '12 个版本可选', '通常每组 4 张']) expect(html).toContain(text)
    expect(html).not.toContain('价格待配置')
    const trigger = renderToStaticMarkup(<ImageModelPicker value="Midjourney v8.2-High" imageSize="2K" onChange={vi.fn()} />)
    expect(trigger).toContain('12 💎/组 · 通常 4 张，折合 3 💎/图')
    for (const text of ['特惠版', '稳定版', '高清生成']) expect(html).not.toContain(text)
    expect(trigger).not.toContain('/ 组 / 次')
  })
  it('renders one accessible compact trigger with the model, line and price in its title', () => {
    const html = renderToStaticMarkup(<ImageModelPicker value="nano-banana-pro-official-t3" imageSize="2K" onChange={vi.fn()} />)
    expect(html).toContain('Nano Banana Pro · 官方 T3')
    expect(html).toContain('10.0 💎')
    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('data-current-line="官方 T3"')
    expect(html).not.toContain('role="dialog"')
  })

  it('renders each model once and only the browsed family routes with right-aligned prices', () => {
    const html = renderPanel()
    expect(html.match(/data-family-id=/g)).toHaveLength(8)
    expect(html).not.toContain('data-family-id="seedream-5-pro"')
    expect(html).not.toContain('Flare')
    expect(html).not.toContain('data-family-id="nano-banana-2"')
    expect(html).not.toContain('data-family-id="nano-banana-2-lite"')
    expect(html.match(/data-line-model=/g)).toHaveLength(4)
    expect(html).toContain('特价线路')
    expect(html).toContain('稳定线路')
    expect(html).toContain('官方 T3')
    expect(html).toContain('官方优质')
    expect(html).toContain('5.0 💎')
    expect(html).toContain('10.0 💎')
    expect(html).toContain('7.0 💎')
    expect(html).toContain('1K / 2K / 4K')
    expect(html).not.toContain('更多线路')
    expect(html).not.toContain('收起备用线路')
    expect(html).not.toContain('data-line-model="gpt-image-2"')
    expect(html).toContain('data-line-model="nano-banana-pro"')
  })

  it('shows Nano Banana 2.1 in second position and displays the 4K prices for its four lines', () => {
    const html = renderToStaticMarkup(<ImageModelPickerContent
      value="nano-banana-2.1-T3" familyId="nano-banana-2.1" imageSize="4K"
      onFamilyChange={vi.fn()} onChange={vi.fn()}
    />)
    expect([...html.matchAll(/data-family-id="([^"]+)"/g)].slice(0, 2).map(match => match[1])).toEqual(['nano-banana-pro', 'nano-banana-2.1'])
    expect(html.match(/data-line-model=/g)).toHaveLength(4)
    expect(html).toContain('8.0 💎')
    expect(html).toContain('6.0 💎')
    expect(html.match(/3\.7 💎/g)).toHaveLength(2)
  })

  it('shows the four GPT-Image-2 lines and lists it immediately after GPT-Image-2.5 Sunburst', () => {
    const html = renderToStaticMarkup(<ImageModelPickerContent
      value="gpt-image-2" familyId="gpt-image-2" imageSize="2K" onFamilyChange={vi.fn()} onChange={vi.fn()}
    />)
    const families = [...html.matchAll(/data-family-id="([^"]+)"/g)].map(match => match[1])
    expect(families[families.indexOf('gpt-image-2.5-sunburst') + 1]).toBe('gpt-image-2')
    expect(html.match(/data-line-model=/g)).toHaveLength(4)
    for (const line of ['官转线路', '稳定优质', '4K专线', '特价线路']) expect(html).toContain(line)
    expect(html).not.toContain('更多线路')
    expect(html).not.toContain('收起备用线路')
  })

  it('shows stable and 4K-only Sunburst as separate lines with fixed prices', () => {
    const html = renderToStaticMarkup(<ImageModelPickerContent
      value="gemini-3-pro-image-preview" familyId="gpt-image-2.6-sunburst" imageSize="2K"
      onFamilyChange={vi.fn()} onChange={vi.fn()}
    />)
    expect(html.match(/data-line-model=/g)).toHaveLength(5)
    for (const text of ['官转线路', '稳定优质', '4K专线', '仅 4K', '特价线路', '1K动图线路', '10.0 💎', '3.75 💎', '5.0 💎', '3.7 💎', '1.5 💎']) {
      expect(html).toContain(text)
    }
  })

  it('preserves the stable selection saved under the previous backup ID', () => {
    const html = renderPanel('nano-banana-pro')
    expect(html).toContain('data-line-model="nano-banana-pro"')
    expect(html).toContain('aria-checked="true"')
    expect(html).toContain('稳定线路')
  })

  it('updates size-dependent prices without adding unsupported claims', () => {
    expect(renderPanel('gemini-3-pro-image-preview', '1K')).toContain('10.0 💎')
    expect(renderPanel('gemini-3-pro-image-preview', '4K')).toContain('12.5 💎')
    expect(renderPanel('gemini-3-pro-image-preview', '4K')).toContain('9.0 💎')
    expect(renderPanel()).not.toMatch(/更稳定|最快|最高画质/)
  })

  it('only marks a previously selected line as last used, not a default preview', () => {
    const props = {
      value: 'gpt-image-2', familyId: 'nano-banana-pro',
      imageSize: '2K' as const, onFamilyChange: vi.fn(), onChange: vi.fn(),
    }
    expect(renderToStaticMarkup(<ImageModelPickerContent {...props} />)).not.toContain('上次使用')
    expect(renderToStaticMarkup(<ImageModelPickerContent {...props} rememberedModel="gemini-3-pro-image-preview" />)).toContain('上次使用')
  })

  it.each(['gallery', 'agent'] as const)('uses uniform cards and a price heading across every family in %s', scope => {
    for (const familyId of ['nano-banana-pro', 'nano-banana-2.1', 'nano-banana-3', 'gpt-image-2.6-sunburst', 'gpt-image-2.5-sunburst', 'gpt-image-2', 'seedream-v5.5', 'midjourney-v82']) {
      const html = renderToStaticMarkup(<ImageModelPickerContent value="gemini-3-pro-image-preview" familyId={familyId}
        imageSize="2K" scope={scope} onFamilyChange={vi.fn()} onChange={vi.fn()} />)
      const cards = html.match(/data-image-line-card=/g) ?? []
      expect(cards.length).toBeGreaterThan(0)
      expect(html.match(/class="imlc-info"/g)).toHaveLength(cards.length)
      expect(html.match(/class="imlc-summary"/g)).toHaveLength(cards.length)
      expect(html).not.toContain('imlc-footer')
      expect(html).toContain('<span>价格</span>')
      expect(html).not.toContain('积分 / 张')
      expect(html).not.toContain('bg-[var(--app-bg-soft)] px-1.5 py-0.5')
    }
  })
})
