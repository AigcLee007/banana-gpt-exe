import { expect, test } from '@playwright/test'
import { writeFileSync, readFileSync } from 'node:fs'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'

const dir = 'docs/superpowers/specs/2026-12-23-workbench/'
type Scene = {
  file: string
  theme: string
  panel: string
  openModels: boolean
  viewport: [number, number]
  boxes: Record<string, number[]>
}
const scenes: Scene[] = JSON.parse(readFileSync(dir + 'baseline.json', 'utf8')).scenes
for (const s of scenes)
  test(s.file, async ({ page }, info) => {
    // The first scene also starts Vite's transforms and decodes the preview assets.
    test.setTimeout(60000)
    const [width, height] = s.viewport
    await page.setViewportSize({ width, height })
    await page.goto('/e2e/workbench/?theme=' + s.theme)
    await expect(page.locator('[data-wb="frame"]')).toBeVisible()
    if (s.panel === 'changes') await page.getByRole('tab', { name: /变更/ }).click()
    if (s.openModels) await page.locator('[data-wb="model"]').click()
    await expect(page.locator('[data-wb="frame"]')).toHaveAttribute('data-ready', 'true', { timeout: 20000 })
    await page.evaluate(async () => {
      await document.fonts.ready
    })
    await page.mouse.move(1, 1)
    const received = await page.screenshot({ animations: 'disabled', caret: 'hide' })
    const reference = readFileSync(dir + s.file)
    const a = PNG.sync.read(reference),
      b = PNG.sync.read(received)
    await info.attach('reference', { body: reference, contentType: 'image/png' })
    await info.attach('actual', { body: received, contentType: 'image/png' })
    expect([b.width, b.height]).toEqual([a.width, a.height])
    const d = new PNG({ width: a.width, height: a.height })
    const changed = pixelmatch(a.data, b.data, d.data, a.width, a.height, { threshold: 0.15, includeAA: false })
    writeFileSync(info.outputPath('actual.png'), received)
    writeFileSync(info.outputPath('reference.png'), reference)
    writeFileSync(info.outputPath('diff.png'), PNG.sync.write(d))
    const boxes: Record<string, number[]> = {}
    await info.attach('diff', { body: PNG.sync.write(d), contentType: 'image/png' })
    expect.soft(changed / (a.width * a.height)).toBeLessThanOrEqual(0.01)
    for (const [key, ref] of Object.entries(s.boxes)) {
      const scope = ['site', 'campaign', 'spring'].includes(key)
        ? page.frameLocator('iframe[data-wb-preview]')
        : page
      const rect = await scope.locator('[data-wb="' + key + '"]').boundingBox()
      if (!rect) throw Error('Missing region ' + key)
      const actual = [rect.x, rect.y, rect.width, rect.height]
      boxes[key] = actual
      actual.forEach((v, i) => expect.soft(Math.abs(v - ref[i]), key + ' / ' + i).toBeLessThanOrEqual(2))
    }
    const ratio = changed / (a.width * a.height)
    writeFileSync(info.outputPath('metrics.json'), JSON.stringify({ ratio, boxes }, null, 2))
    console.log(s.file, ratio)
  })
