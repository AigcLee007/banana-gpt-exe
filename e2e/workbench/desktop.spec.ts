import { launchOffline } from './offline'
import { expect, test } from '@playwright/test'

// Exercise the local build in a fresh profile. Run npm run build first.
for (const enabled of [false, true])
  test('Electron desktop flag ' + enabled, async ({}, info) => {
    const executablePath = process.env.WORKBENCH_PACKED_EXE
    const app = await launchOffline({
      executablePath,
      args: ['--user-data-dir=' + info.outputPath('profile'), ...(executablePath ? [] : ['.'])],
      env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: enabled ? '1' : '0' },
    })
    try {
      const win = await app.firstWindow()
      await win.waitForURL('app://local/index.html')
      expect(await app.evaluate(({ app }) => app.isPackaged)).toBe(Boolean(executablePath))
      await expect(app.evaluate(() => fetch('https://offline.invalid/'))).rejects.toThrow('Offline fixture not ready')
      await expect(app.evaluate(() => process.getBuiltinModule('net').connect(1, '127.0.0.1')))
        .rejects.toThrow('Offline fixture blocked TCP')
      await expect(app.evaluate(({ net }) => net.fetch('https://offline.invalid/'))).rejects.toThrow(/ERR_BLOCKED_BY_CLIENT/)
      const prefs = await app.evaluate(({ BrowserWindow }) => {
        const contents = BrowserWindow.getAllWindows()[0].webContents
        const { sandbox, nodeIntegration, contextIsolation, webSecurity } =
          Reflect.get(contents, 'getLastWebPreferences').call(contents)
        return { sandbox, nodeIntegration, contextIsolation, webSecurity }
      })
      expect(prefs).toEqual({ sandbox: true, nodeIntegration: false, contextIsolation: true, webSecurity: true })
      expect(await win.evaluate(() => ({
        bridge: Boolean(Reflect.get(window, 'workbench')),
        node: typeof Reflect.get(window, 'require') === 'function',
        ipc: Boolean(Reflect.get(window, 'ipcRenderer')),
      }))).toEqual({ bridge: enabled, node: false, ipc: false })
      const shell = win.locator('[data-wb="frame"]')
      const back = win.getByRole('button', { name: '返回工作台' })
      if (!enabled) {
        await expect(win.locator('#root')).not.toBeEmpty()
        await expect(shell).toHaveCount(0)
        await expect(back).toHaveCount(0)
        return
      }
      await expect(shell).toBeVisible()
      await expect(shell).not.toContainText('云岫')
      await win.screenshot({ path: info.outputPath('desktop.png') })
      const draft = win.getByRole('textbox', { name: '任务输入' })
      await draft.fill('只转交草稿')
      const studio = win.locator('#atstudio')
      const toggle = win.getByRole('button', { name: '切换预览区' })
      const expand = win.getByRole('button', { name: '展开或收起工作区' })
      await toggle.click()
      await expect(studio).toHaveAttribute('data-view', 'chat')
      await expect(win.getByRole('tablist')).toBeHidden()
      await win.screenshot({ path: info.outputPath('chat.png') })
      await toggle.click()
      await expect(studio).toHaveAttribute('data-view', 'both')
      for (const name of ['预览', '变更', '素材', '终端']) {
        await win.getByRole('tab', { name }).click()
        await expect(win.getByRole('tabpanel', { name })).toBeVisible()
        await expect(draft).toHaveValue('只转交草稿')
      }
      await expand.click()
      await expect(studio).toHaveAttribute('data-view', 'focus')
      await expect(draft).toBeHidden()
      const panel = win.getByRole('region', { name: '工具回放' })
      await panel.getByText('开始回放').click()
      await expect(panel.getByText('继续模拟')).toBeVisible()
      await panel.getByText('检查画布尺寸').click()
      await expect(panel.getByText(/1920 × 1080/)).toBeVisible()
      await win.screenshot({ path: info.outputPath('focus.png') })
      await panel.getByText('停止回放').click()
      await expand.click()
      await expect(studio).toHaveAttribute('data-view', 'both')
      await win.reload()
      await expect(draft).toHaveValue('只转交草稿')
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1024, 700))
      for (const name of ['图片创作', '视频创作', '打开经典 Agent']) {
        await win.locator('[data-wb="nav"],[data-wb="top"]').getByRole('button', { name }).click()
        if (name !== '打开经典 Agent') {
          await expect(shell).toBeVisible()
          await win.getByRole('button', { name: `经典${name.slice(0,2)}编辑器` }).click()
        }
        await expect(back).toBeVisible()
        await win.locator('header.safe-area-top').screenshot({ path: info.outputPath(`${name}.png`) })
        await expect(back).toBeInViewport({ ratio: 1 })
        expect(await back.evaluate(button => button.closest('header')?.querySelector('button') === button)).toBe(true)
        if (name === '打开经典 Agent') {
          const title = await win.locator('[data-agent-header-title]').boundingBox()
          const tabs = await win.locator('[data-aap-mode-tabs]:visible').boundingBox()
          expect(title!.x + title!.width).toBeLessThanOrEqual(tabs!.x)
        }
        await back.click()
        await expect(shell).toBeVisible()
        await expect(draft).toHaveValue('只转交草稿')
      }
      await win.getByRole('button', { name: '转至经典 Agent 确认' }).click()
      await expect(back).toBeVisible()
      await expect(win.getByText('只转交草稿').first()).toBeVisible()
      await back.click()
      await expect(draft).toHaveValue('')
      await win.reload()
      await expect(draft).toHaveValue('')
    } finally {
      await app.close()
    }
  })
