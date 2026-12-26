import { expect, it } from 'vitest'
import { localPlan } from './planning'
import { starter, compileSite, siteSteps } from './site'
const goal =
  '帮我为云岫茶社做一个春茶上新官网。生成主视觉、产品图和一段 5 秒的宣传视频，接入首页后用浏览器检查一下效果。'
const sources = ['hero.png', 'product.webp', 'film.mp4']
it('plans two distinct stills and a five second film without allowing extra requests', () => {
  const { steps } = localPlan(goal)
  expect(steps.map((s) => s.tool)).toEqual(['image', 'image', 'video'])
  expect(steps[2]).toMatchObject({ seconds: 5, source: steps[0].id })
  expect(() => siteSteps(goal, '[{"tool":"video","prompt":"茶"}]')).toThrow()
})
it('compiles only a static, complete homepage', () => {
  const code = starter(goal)
  const html = compileSite(code, sources)
  expect(html).toContain('<title>云岫茶社</title>')
  for (const src of sources) expect(html).toContain('src="' + src + '"')
  for (const injection of [
    '<script>alert(1)</script>',
    '<img src="https://example.org">',
    '<hero onclick="x"/>',
    '<film/>',
    '',
  ])
    expect(() => compileSite(code.replace('<hero/>', injection), sources)).toThrow()
  expect(() => compileSite(code, ['blob:x" onerror="x', ...sources])).toThrow()
})
