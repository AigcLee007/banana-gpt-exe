import { rename } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { launchOffline } from './offline'
import type {} from '../../src/workbench/runtime/contracts'

// Build the previous revision in a separate folder. Never point this at a real profile.
test('previous workbench profile keeps draft, document, category, favourite and account after upgrade', async ({},info) => {
  const previous = process.env.WORKBENCH_PREVIOUS_APP
  test.skip(!previous,'Requires a previous built Electron app directory')
  test.setTimeout(180000)
  const profile = '--user-data-dir='+info.outputPath('upgrade')
  for (const old of [true,false]) {
    const stage = process.env.WORKBENCH_MAC_STAGE
    const executablePath = old && !stage ? undefined : process.env.WORKBENCH_PACKED_EXE
    if (stage) {
      if (process.platform !== 'darwin' || !process.env.RUNNER_TEMP ||
          !stage.startsWith(process.env.RUNNER_TEMP + '/p09.') ||
          !executablePath?.startsWith(join(stage,'installed.app','Contents','MacOS') + '/'))
        throw Error('Expected isolated macOS application staging directory')
      if (!old) {
        await rename(join(stage,'installed.app'),join(stage,'previous.app'))
        await rename(join(stage,'candidate.app'),join(stage,'installed.app'))
      }
    }
    const step = <T>(title:string, action:()=>Promise<T>) =>
      test.step((old ? 'previous' : 'candidate')+' '+title, action, { timeout:45000 })
    const app = await step('launch and install offline fixture', () => launchOffline({
      executablePath,
      // The two ad-hoc builds cannot interact with a macOS approval prompt
      // on a hosted runner. Isolate the fixture from the login keychain.
      args:stage ? [profile,'--use-mock-keychain'] : executablePath ? [profile] : [profile,old ? previous! : '.'],
      env:{...process.env,VITE_DEV_SERVER_URL:'',AITTCO_WORKBENCH:'1',AITTCO_WORKBENCH_AGENT_PREVIEW:'1'},
    }))
    try {
      const page = await app.firstWindow()
      page.setDefaultTimeout(30000)
      await step('prepare renderer', () => app.evaluate(({ BrowserWindow })=>{
        BrowserWindow.getAllWindows()[0].setContentSize(1450,900)
        globalThis.fetch = async url=>{
          if (new URL(String(url)).pathname !== '/v1/models') throw Error('offline')
          return Response.json({data:[{id:'gpt-6-astra'}]})
        }
      }))
      await page.route(/^https?:/,route=>route.abort())
      await expect(page.locator('[data-wb="frame"]')).toBeVisible({timeout:30000})
      if (old) {
        await step('persist fixture account', () => page.evaluate(()=>window.workbench!.connect('offline-upgrade-1234')))
        await page.reload()
      }
      const button = (name:string) => page.getByRole('button',{name,exact:true})
      // The regular DMG has no preview models. Check the persisted account
      // directly on both launches instead of inferring it from a model label.
      await step('verify account', () => expect.poll(() => page.evaluate(() => window.workbench!.connectionStatus()))
        .toMatchObject({ persistent:true, mask:'••••1234' }))
      if (!stage) await expect(page.locator('[data-wb="model"]')).toContainText('GPT-6',{timeout:30000})
      const draft = page.getByLabel('任务输入')
      const tab = page.getByRole('tab',{name:'素材'})
      if (old) {
        await expect(button('技能中心')).toBeDisabled()
        await draft.fill('旧任务的未发送草稿')
        await button('素材库').click()
        await page.getByLabel('导入项目文件').setInputFiles({name:'brief.md',mimeType:'text/markdown',buffer:Buffer.from('云岫春茶')})
        await page.getByLabel('选择brief.md',{exact:true}).check()
        await page.getByLabel('批量分类').fill('春季')
        await button('移入分类').click()
        await button('批量收藏').click()
        await expect(page.getByLabel('按分类筛选').locator('option',{hasText:'春季'})).toHaveCount(1)
      } else {
        await expect(button('技能中心')).toBeEnabled()
        await expect(draft).toHaveValue('旧任务的未发送草稿')
        if (await tab.getAttribute('aria-selected') !== 'true') await button('素材库').click()
        await page.getByLabel('按分类筛选').selectOption({label:'春季'})
        await button('只看收藏').click()
        await page.getByText('brief.md',{exact:true}).click()
        await expect(page.getByRole('region',{name:'项目文件'}).locator('pre')).toHaveText('云岫春茶')
        await button('技能中心').click()
        await expect(page.getByRole('dialog',{name:'技能中心'})).toContainText('未启用')
      }
    } finally { await step('exit', () => app.close()) }
  }
})
