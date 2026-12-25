import { expect, type ElectronApplication, type Locator } from '@playwright/test'

export async function saveDownload(app: ElectronApplication, trigger: Locator, path: string) {
  await app.evaluate(({session}, path) => {
    Reflect.set(globalThis,'saved','')
    session.defaultSession.once('will-download',(_,item) => {
      item.setSavePath(path)
      item.once('done',(_,state)=> Reflect.set(globalThis,'saved',state))
    })
  },path)
  await trigger.click()
  await expect.poll(() => app.evaluate(()=>Reflect.get(globalThis,'saved')),{timeout:12000}).toBe('completed')
}
