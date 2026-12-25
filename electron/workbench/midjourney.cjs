// Midjourney jobs accept a fixed-site submission or a read-only lookup. Never
// send a bearer token to a URL supplied by a task result.
const { origin } = require('./transport.cjs')
const { bananaResult } = require('./bananaImage.cjs')
const { validLocalId } = require('./h3Submit.cjs')
const fast = 'Midjourney-v8.2-Fast'
const full = 'Midjourney-全系列'
const limit = 128 * 1024 * 1024
function valid(f) {
  if (![full,fast].includes(f?.model)) return false
  if ('lookup' in f) return Object.keys(f).length===2 && validLocalId(f.lookup)
  if (!Object.keys(f).every(k=>['model','prompt','size','n','version','niji_version','quality','images'].includes(k)) ||
      typeof f.prompt!=='string' || !f.prompt.trim() || f.prompt.length>32768 || f.n!==1 ||
      typeof f.size!=='string' || !/^[1-9]\d{0,3}:[1-9]\d{0,3}$/.test(f.size)) return false
  if (f.model===full) {
    if (!['1:1','3:2','2:3','4:3','3:4','5:4','4:5','16:9','9:16','21:9'].includes(f.size) || f.quality!=='auto' ||
        !((['8.2','8.1','8','7','6.1','6','5.2','5.1','5'].includes(f.version) && f.niji_version===undefined) ||
          (['7','6','5'].includes(f.niji_version) && f.version===undefined))) return false
  } else if (f.quality !== undefined || f.version!==undefined || f.niji_version!==undefined) return false
  if (!('images' in f)) return true
  let size=0
  return Array.isArray(f.images) && f.images.length>0 && f.images.length<=5 && f.images.every(s=>{
    if(typeof s!=='string' || (size+=s.length)>limit) return false
    return f.model===fast ? /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/]+={0,2}$/.test(s) :
      /^https:\/\/(?:[\w-]+\.)*uguu\.se\/[\w./-]+$/.test(s)
  })
}
async function bytes(response,max) {
  if (!response.ok || response.redirected) throw Error()
  let length=0
  const chunks=[]
  for await(const chunk of response.body){
    if ((length+=chunk.length)>max) throw Error()
    chunks.push(chunk)
  }
  if (!length) throw Error()
  return Buffer.concat(chunks,length)
}
async function midjourney(f,request,headers,signal) {
  const prefix=origin+(f.model===fast?'/mouxihub-midjourney-v82':'/midjourney-v82')
  const options={method:'GET',headers,signal,redirect:'error',credentials:'omit',cache:'no-store'}
  const json=async (url,post=false)=>JSON.parse((await bytes(await request(url,post?{...options,method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(f)}:options),limit)).toString('utf8'))
  if(!f.lookup){
    const data=await json(prefix+'/generations',true)
    if (!validLocalId(data.task_id)) throw Error()
    return {midjourneyId:data.task_id}
  }
  const task=await json(prefix+'/tasks/'+f.lookup)
  if (['NOT_START','SUBMITTED','QUEUED','PENDING','IN_PROGRESS','RUNNING','PROCESSING'].includes(task.status)) return {midjourneyId:f.lookup}
  if(task.status==='FAILURE') return {midjourneyId:f.lookup,failed:true}
  if(task.status!=='SUCCESS') throw Error()
  const data=task.result?.data
  if(!Array.isArray(data)||!data.length||data.length>4) throw Error()
  if(data.every(item=>item.b64_json)) return bananaResult({data},request,signal,limit)
  const path='/v1/tasks/'+f.lookup+'/artifacts'
  const list=await json(origin+path)
  const images=[]
  let remaining=limit
  for(let i=0;i<data.length;i++) {
    const url=new URL(list.artifacts[i].content_url,origin)
    if(url.origin!==origin || url.username || url.password || !url.pathname.startsWith(path+'/') || !/^[\w./-]+$/.test(url.pathname)) throw Error()
    const res=await request(url.href,options)
    const mime=res.headers.get('content-type')?.split(';')[0]
    if (!['image/png','image/jpeg','image/webp'].includes(mime)) throw Error()
    const b64=(await bytes(res,remaining)).toString('base64')
    if((remaining-=b64.length)<0) throw Error()
    images.push({mime,b64})
  }
  return {images,partial:false}
}
module.exports={valid,midjourney}
