import { expect, test } from '@playwright/test'
import { launchOffline } from './offline'
import type {} from '../../src/workbench/runtime/contracts'

test('plan and queue require separate approvals, hand off an original and never replay approvals', async ({}, info) => {
  test.setTimeout(90000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const app = await launchOffline({ executablePath, args: ['--user-data-dir=' + info.outputPath('profile'), ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: '1' } })
  try {
    const page = await app.firstWindow()
    await expect(page.locator('[data-wb="frame"]')).toBeVisible()
    const png = await page.evaluate(() => {
      const c = document.createElement('canvas')
      c.width = 1280
      c.height = 720
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#438975'
      ctx.fillRect(0,0,1280,720)
      ctx.fillStyle = '#fff'
      ctx.font = '80px sans-serif'
      ctx.fillText('茶山 · 本机测试图',300,390)
      return c.toDataURL().split(',')[1]
    })
    await app.evaluate((_, png) => {
      const calls: string[] = []
      Reflect.set(globalThis,'calls',calls)
      globalThis.fetch = async (url, init) => {
        const path = new URL(String(url)).pathname
        if (path === '/v1/models') return Response.json({data:['gpt-6-astra','gpt-image-2','MiniMax-H3'].map(id=>({id}))})
        calls.push(path)
        if (path === '/v1/responses' && !String(init?.body).includes('只输出 JSON')) {
          return Response.json({output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'Tea garden in spring'}]}]})
        }
        if (path === '/v1/responses') return Response.json({output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify([{tool:'image',prompt:'茶山海报'},{tool:'video',prompt:'晨光',source:1}])}]}]})
        if (path !== '/v1/images/generations') throw Error('unexpected')
        if (calls.length === 2) await new Promise(resolve=>Reflect.set(globalThis,'release',resolve))
        return Response.json({data:[{b64_json:png}]})
      }
    },png)
    const calls = () => app.evaluate(()=>Reflect.get(globalThis,'calls'))
    const button = (name:string) => page.getByRole('button',{name,exact:true})
    const plan = page.getByRole('button',{name:/^创作计划/})
    await page.evaluate(()=>window.workbench!.connect('offline-workbench-1234'))
    await page.reload()
    await page.getByLabel('任务输入').fill('先画一张茶山海报，再做短片')
    await page.locator('[data-wb="model"]').click()
    await button('GPT-6 Astra').click()
    await plan.click()
    await button('本机拆分').click()
    await expect(button('核对视频参数')).toBeDisabled()
    await button('添加图片步骤').click()
    await button('添加视频步骤').click()
    await expect(button('移除步骤 3')).toBeDisabled()
    await page.getByLabel('步骤 4 首帧来源').selectOption({label:'步骤 1 的选图'})
    await button('移除步骤 3').click()
    await expect(page.getByLabel('步骤 3 首帧来源')).toHaveJSProperty('selectedIndex',1)
    await button('让模型规划').click()
    expect(await calls()).toEqual([])
    await button('确认请求规划').click()
    await expect(page.getByLabel('步骤 1 提示词')).toHaveValue('茶山海报')
    await button('核对图片参数').click()
    await button('生成图片').click()
    expect(await calls()).toEqual(['/v1/responses'])
    await button('确认生成').click()
    await expect.poll(calls).toHaveLength(2)
    for(const text of ['雨中茶园','待移除']) {
      await page.getByLabel('图片提示词').fill(text)
      await button('加入图片队列').click()
      await button('确认生成').click()
    }
    await button('← 返回工作台').click()
    await button('任务中心').click()
    await button('暂停后续任务').click()
    await button('前移').click()
    await expect(page.getByRole('dialog',{name:'任务中心'}).getByRole('article').nth(1)).toContainText('待移除')
    await button('移出队列').first().click()
    await page.screenshot({path:info.outputPath('v1-tasks.png')})
    await app.evaluate(()=>{Reflect.get(globalThis,'release')()})
    await expect(button('取消本次生成')).toHaveCount(0)
    expect(await calls()).toHaveLength(2)
    await button('继续队列').click()
    await expect(button('查看图片')).toHaveCount(2)
    await button('查看图片').last().click()
    await expect(page.locator('.ic-results article:focus')).toContainText('茶山海报')
    await plan.click()
    await button('选择第 1 张').click({timeout:5000})
    await expect(page.getByAltText('计划产出')).toBeVisible()
    await page.screenshot({path:info.outputPath('v1-plan.png')})
    await button('核对视频参数').click()
    await expect(page.getByAltText('视频首帧')).toBeVisible()
    await expect(page.getByLabel('视频提示词')).toHaveValue('晨光')
    await page.getByRole('button',{name:/生成视频 · 预计/}).click()
    await expect(button('确认扣费并生成')).toBeVisible()
    await button('返回修改').click()
    await button('译为英文').click()
    expect(await calls()).toHaveLength(3)
    await button('确认调用文字模型').click()
    await expect(page.getByLabel('候选提示词')).toHaveValue('Tea garden in spring')
    await expect(page.getByLabel('视频提示词')).toHaveValue('晨光')
    await button('采用并返回').click()
    await expect(page.getByLabel('视频提示词')).toHaveValue('Tea garden in spring')
    await page.getByRole('button',{name:/生成视频 · 预计/}).click()
    await expect(button('确认扣费并生成')).toBeVisible()
    await page.reload()
    await plan.click()
    await expect(button('选择第 1 张')).toHaveAttribute('aria-pressed','true')
    const sheet = page.getByRole('dialog',{name:'创作计划'})
    await sheet.getByRole('button',{name:'选择模型',exact:true}).click()
    await sheet.getByRole('button',{name:'GPT-6 Astra'}).click()
    await sheet.getByRole('button',{name:'优化提示词'}).first().click()
    expect(await calls()).toHaveLength(4)
    await button('确认调用文字模型').click()
    await expect(page.getByLabel('候选提示词')).toHaveValue('Tea garden in spring')
    await expect(page.getByLabel('步骤 1 提示词')).toHaveValue('茶山海报')
    await button('采用并返回').click()
    await expect(page.getByLabel('步骤 1 提示词')).toHaveValue('Tea garden in spring')
    await page.screenshot({path:info.outputPath('plan-optimized.png')})
    await button('关闭计划').click()
    await page.getByRole('complementary').getByRole('button',{name:'视频创作',exact:true}).click()
    await expect(page.getByLabel('视频提示词')).toHaveValue('Tea garden in spring')
    await expect(button('确认扣费并生成')).toHaveCount(0)
    expect(await calls()).toEqual(['/v1/responses','/v1/images/generations','/v1/images/generations','/v1/responses','/v1/responses'])
  } finally { await app.close() }
})
