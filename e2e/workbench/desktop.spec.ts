import { _electron, expect, test } from '@playwright/test'

// Exercise the local build in a fresh profile. Run npm run build first.
for (const enabled of [false, true])
  test('Electron desktop flag ' + enabled, async ({}, info) => {
    const executablePath = process.env.WORKBENCH_PACKED_EXE
    const app = await _electron.launch({
      executablePath,
      args: ['--user-data-dir=' + info.outputPath('profile'), ...(executablePath ? [] : ['.'])],
      env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: enabled ? '1' : '0' },
    })
    try {
      const win = await app.firstWindow()
      await win.waitForURL('app://local/index.html')
      expect(await app.evaluate(({ app }) => app.isPackaged)).toBe(Boolean(executablePath))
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
      await win.reload()
      await expect(draft).toHaveValue('只转交草稿')
      for (const name of ['图片创作', '视频创作', '打开经典 Agent']) {
        await win.locator('[data-wb="nav"],[data-wb="top"]').getByRole('button', { name }).click()
        await expect(back).toBeVisible()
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
