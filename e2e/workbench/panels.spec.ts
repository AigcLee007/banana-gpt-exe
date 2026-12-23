import { expect, test } from '@playwright/test'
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
