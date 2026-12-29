const { join } = require('node:path')
const { pathToFileURL } = require('node:url')
const { documentType } = require('./policy.cjs')
const limit = 8 * 1024 * 1024
let busy = false

function validate(action) {
  const bytes = (data, max) => data instanceof Uint8Array && data.length > 0 && data.length <= max
  if (action?.kind === 'read') return !!documentType(action.name) && bytes(action.bytes, limit)
  return action?.kind === 'export' && ['pptx','pdf'].includes(action.format) && typeof action.token === 'string' &&
    (action.cover === undefined || (action.format === 'pptx' && bytes(action.cover, 2*1024*1024)))
}

async function convert(action, docs, signal) {
  if (!validate(action) || signal.aborted) throw Error('BAD_REQUEST')
  if (busy) return {error:'文档处理中，请稍后重试'}
  const { BrowserWindow, session } = require('electron')
  const root = join(__dirname,'../../../dist')
  const entry = join(root,'office.html')
  const isolated = session.fromPartition('office-local',{cache:false})
  const assets = pathToFileURL(join(root,'assets')).href + '/'
  isolated.webRequest.onBeforeRequest((details, done) => {
    const allowed = details.url === pathToFileURL(entry).href ||
      (details.url.startsWith(assets) && /^[\w.-]+\.js$/.test(details.url.slice(assets.length)))
    done({cancel:!allowed})
  })
  isolated.setPermissionRequestHandler((_wc,_permission,done)=>done(false))
  isolated.setPermissionCheckHandler(()=>false)
  const win = new BrowserWindow({show:false,width:800,height:900,webPreferences:{
    session:isolated,sandbox:true,nodeIntegration:false,contextIsolation:true,devTools:false,
    backgroundThrottling:false,webSecurity:true,webgl:false,
  }})
  busy = true
  const destroy = () => { if (!win.isDestroyed()) win.destroy() }
  let timer
  try {
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
    win.webContents.on('will-navigate',event=>event.preventDefault())
    signal.addEventListener('abort',destroy,{once:true})
    const run = async () => {
      await win.loadFile(entry)
      const payload = action.kind === 'read'
        ? {format:documentType(action.name),data:Buffer.from(action.bytes).toString('base64')}
        : {format:action.format,docs,cover:action.cover && Buffer.from(action.cover).toString('base64')}
      const result = await win.webContents.executeJavaScript('globalThis.convert('+JSON.stringify(payload)+')')
      if (result.error) return {error:result.error}
      if (action.kind === 'read') {
        if (!result.text || Buffer.byteLength(result.text)>131072) throw Error()
        return {text:result.text}
      }
      const bytes = action.format === 'pdf'
        ? await win.webContents.printToPDF({printBackground:true,preferCSSPageSize:true})
        : Buffer.from(result.base64,'base64')
      if (!bytes.length || bytes.length > 12*1024*1024) throw Error()
      return {bytes}
    }
    return await Promise.race([run(),new Promise(resolve=>{
      timer = setTimeout(()=>resolve({error:'处理超时，请拆分文档'}),15000)
      win.once('closed',()=>resolve({error:'文档处理已中止'}))
    })])
  } catch {
    return {error:'无法处理文档，请检查文件后重试'}
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort',destroy)
    destroy()
    busy = false
  }
}
module.exports = {validate,convert}
