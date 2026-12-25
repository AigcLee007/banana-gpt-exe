import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { Transport } from './Transport'
it('shows time and locks playback when encoding', () => {
  const html = renderToStaticMarkup(<Transport seconds={5} progress={1} motion="推进" playing={false} busy changeMotion={vi.fn()} changeSeconds={vi.fn()} toggle={vi.fn()} seek={vi.fn()} />)
  expect(html).toContain('5.0 s')
  expect(html).toContain('重播')
  expect(html).toContain('disabled')
})
import { Studio } from './Studio'
it.each(['image','video'] as const)('keeps the %s editor local and makes legacy an explicit choice',mode => {
  const html = renderToStaticMarkup(<Studio mode={mode} navigate={vi.fn()} classic={vi.fn()} draft="示例" />)
  expect(html).toContain('返回工作台')
  expect(html).toContain('经典')
  expect(html).toContain(mode==='video'?'导出 WebM':'导出 PNG')
  expect(html).not.toContain('示例')
})
