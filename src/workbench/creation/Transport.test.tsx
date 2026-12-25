import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { Transport } from './Transport'
it('shows time and locks playback when encoding', () => {
  const html = renderToStaticMarkup(<Transport seconds={5} progress={1} motion="推进" playing={false} busy changeMotion={vi.fn()} changeSeconds={vi.fn()} toggle={vi.fn()} seek={vi.fn()} />)
  expect(html).toContain('5.0 s')
  expect(html).toContain('重播')
  expect(html).toContain('disabled')
})
