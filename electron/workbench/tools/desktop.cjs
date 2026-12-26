const { spawn,execFile }=require('node:child_process')
const { promisify }=require('node:util')
const { join }=require('node:path')
const fs=require('node:fs/promises')
const {tmpdir}=require('node:os')
const {sensitive}=require('./files.cjs')

function actionable(permit,live){
  return live.granted===true && live.sensitive===false && !!permit.target && live.target===permit.target &&
    Number.isSafeInteger(permit.frame)&&live.frame===permit.frame
}
function validDesktop(request){
 if(!request||typeof request!=='object'||Array.isArray(request))return false
 if(request.kind==='stop'||request.kind==='pause')return Object.keys(request).length===1
 return request.kind==='start' && Object.keys(request).length===3 && typeof request.click==='boolean' &&
   typeof request.text==='string' && !!request.text.trim() && request.text.length<=240 &&
   !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(request.text) && !sensitive.test(request.text) &&
   !/(?:密码|验证码|支付口令|私钥|password|one.time.code|\d{13,19})/i.test(request.text)
}

async function compile(directory,signal){
 const {SystemRoot,windir,TEMP,TMP}=process.env
 const framework=join(SystemRoot,'Microsoft.NET','Framework64','v4.0.30319')
 const options={cwd:directory,windowsHide:true,env:{SystemRoot,windir,TEMP,TMP}}
 await fs.writeFile(join(directory,'WindowAgent.cs'),await fs.readFile(join(__dirname,'WindowAgent.cs')),{flag:'wx'})
 const references=['UIAutomationClient','UIAutomationTypes','WindowsBase'].map(name=>'/reference:'+join(framework,'WPF',name+'.dll'))
 await promisify(execFile)(join(framework,'csc.exe'),['/nologo','/noconfig','/target:winexe','/platform:x64','/codepage:65001','/reference:System.dll','/reference:System.Core.dll','/reference:System.Drawing.dll','/reference:System.Windows.Forms.dll',...references,'/out:WindowAgent.exe','WindowAgent.cs'],{...options,signal,timeout:15000})
 return options
}
async function runDesktop(request,signal,emit,control){
 if(process.platform!=='win32'||process.arch!=='x64'||!validDesktop(request)||request.kind!=='start')throw Error('DESKTOP_UNAVAILABLE')
 const directory=await fs.mkdtemp(join(tmpdir(),'aittco-window-'))
 try{
   const options=await compile(directory,signal)
   signal.throwIfAborted()
   if(control.paused)return {state:'cancelled',count:0}
   return await new Promise((resolve,reject)=>{
     const child=spawn(join(directory,'WindowAgent.exe'),[],{...options,stdio:['pipe','pipe','ignore']})
     const kill=()=>child.kill()
     signal.addEventListener('abort',kill,{once:true})
     const timer=setTimeout(kill,150000)
     let buffer='',last={state:'cancelled',count:0}
     control.pause=()=>{if(child.stdin.writable)child.stdin.write('pause\n')}
     child.once('error',()=>reject(Error('DESKTOP_UNAVAILABLE')))
     child.once('close',code=>{
       clearTimeout(timer)
       signal.removeEventListener('abort',kill)
       control.pause=null
       if(signal.aborted||code!==0)return resolve({state:'cancelled',count:last.count})
       resolve(last.state==='verified'&&last.count===request.text.length?last:{state:last.state==='blocked'?'blocked':'cancelled',count:last.count})
     })
     child.stdout.setEncoding('ascii')
     child.stdout.on('data',chunk=>{
       buffer+=chunk
       const lines=buffer.split(/\r?\n/)
       buffer=lines.pop()
       if(buffer.length>100)kill()
       for(const line of lines){
         const match=/^(waiting|typing|paused|cancelled|verified|blocked):(\d{1,3})$/.exec(line)
         if(!match||+match[2]>request.text.length||signal.aborted){kill();break}
         last={state:match[1],count:+match[2]}
         try{emit(last)}catch{kill()}
       }
     })
     child.stdin.on('error',()=>{})
     child.stdin.write((request.click?'1':'0')+Buffer.from(request.text).toString('base64')+'\n')
   })
 }catch{
    if(signal.aborted)return {state:'cancelled',count:0}
    throw Error('DESKTOP_UNAVAILABLE')
 }finally{
    for(const file of ['WindowAgent.exe','WindowAgent.cs'])await fs.unlink(join(directory,file)).catch(()=>{})
    await fs.rmdir(directory).catch(()=>{})
 }
}
module.exports={validDesktop,actionable,runDesktop,compile}
