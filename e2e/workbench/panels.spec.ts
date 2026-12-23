import { expect, test } from '@playwright/test'

for (const [width, height] of [
  [1024, 700],
  [1280, 860],
  [1920, 1080],
]) {
  test(`桌面布局 ${width}×${height} 可访问输入区和面板`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/e2e/workbench/?theme=dark')
    const frame = page.locator('[data-wb="frame"]')
    await expect(frame).toHaveAttribute('data-ready', 'true')
    for (const id of ['new', 'compose', 'send', 'tabs', 'status']) {
      await expect(page.locator(`[data-wb="${id}"]`)).toBeInViewport({ ratio: 0.99 })
    }
    await page.getByRole('button', { name: '收起侧栏' }).click()
    await expect(page.locator('[data-wb="nav"]')).toBeHidden()
    await page.getByRole('button', { name: '打开侧栏' }).click()
    await expect(page.locator('[data-wb="nav"]')).toBeVisible()
    await page.getByRole('button', { name: '展开或收起工作区' }).click()
    await expect(page.locator('[data-wb="chat"]')).toBeHidden()
    await page.getByRole('button', { name: '展开或收起工作区' }).click()
    await expect(page.getByRole('textbox', { name: '任务输入' })).toBeInViewport()
  })
}
test('切换四栏不销毁输入和选择', async ({ page }) => {
  await page.goto('/e2e/workbench/?theme=light')
  const box = page.getByRole('textbox', { name: '任务输入' })
  await box.fill('下一步只修改标题')
  for (const name of [/变更/, /终端/, /素材/, /预览/]) {
    const tab = page.getByRole('tab', { name })
    await tab.click()
    await expect(tab).toHaveAttribute('aria-selected', 'true')
    await expect(box).toHaveValue('下一步只修改标题')
  }
})
