import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { launchOffline } from './offline'

test('local poster to motion clip and back keeps draft, files decode',async ({},info) => {
  test.setTimeout(60000)
  const app = await launchOffline({args:['--user-data-dir='+info.outputPath('profile'),'.'],env:{...process.env,VITE_DEV_SERVER_URL:'',AITTCO_WORKBENCH:'1'}})
  try {
    const page = await app.firstWindow()
    const button = (name:string) => page.getByRole('button',{name,exact:true}).first()
    const draft = page.getByLabel('任务输入')
    await draft.fill('山海之间')
    await button('图片创作').click()
    page.setDefaultTimeout(5000)
    await page.getByText('使用草稿前 60 字').click()
    await button('海湾').click()
    await page.screenshot({path:info.outputPath('poster.png')})
    async function save(label:string,name:string) {
      await app.evaluate(({session}, path) => {
        Reflect.set(globalThis,'saved','')
        session.defaultSession.once('will-download',(_,item) => {
          item.setSavePath(path)
          item.once('done',(_,state)=> Reflect.set(globalThis,'saved',state))
        })
      },info.outputPath(name))
      await button(label).click()
      await expect.poll(() => app.evaluate(()=>Reflect.get(globalThis,'saved')),{timeout:12000}).toBe('completed')
      return readFile(info.outputPath(name))
    }
    const png = await save('导出 PNG','poster-out.png')
    expect(png.readUInt32BE(16)).toBe(1280)
    await page.getByLabel('导入照片').setInputFiles(info.outputPath('poster-out.png'))
    await expect(button('移除照片')).toBeVisible()
    await page.getByRole('textbox',{name:'画面文字'}).fill('')
    await button('9:16').click()
    await page.getByLabel('格式').selectOption('jpeg')
    expect((await save('导出 JPEG','cover.jpeg')).readUInt16BE()).toBe(0xffd8)
    await button('制作短片 →').click()
    await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1024,700))
    await button('播放').click()
    await button('暂停').click()
    await page.screenshot({path:info.outputPath('clip.png')})
    await button('导出 WebM').click()
    await button('取消处理').click()
    const clip = await save('导出 WebM','clip.webm')
    const decoded = await page.evaluate(async bytes => {
      const video = document.createElement('video')
      video.muted = true
      video.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],{type:'video/webm'}))
      await video.play()
      video.pause()
      URL.revokeObjectURL(video.src)
      return [video.videoWidth,video.videoHeight,video.duration]
    },clip.toString('base64'))
    expect(decoded.slice(0,2)).toEqual([720,1280])
    // Realtime capture timestamps start at the first encoded frame.
    expect(Math.abs(decoded[2]-3)).toBeLessThan(.25)
    await button('← 返回工作台').click()
    await expect(draft).toHaveValue('山海之间')
    await button('图片创作').click()
    await expect(button('移除照片')).toBeVisible()
    await button('素材库').click()
    await expect(page.getByRole('tabpanel',{name:'素材'})).toBeVisible()
  } finally {await app.close()}
})
