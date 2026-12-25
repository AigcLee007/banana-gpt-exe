const {readVisionaryResult} = require('../visionary-result.cjs')

// Only the UI line ID crosses IPC. The main process chooses the billable model.
const lines = new Map([
  ['nano-banana-pro-official-t3', {model:'nano-banana-pro-T3'}],
  ['nano-banana-pro-better', {model:'nano-banana-pro-better'}],
  ['nano-banana-2.1-T3', {model:'nano-banana-2.1-T3'}],
  ['nano-banana-2.1-better', {model:'nano-banana-2.1-better'}],
  ['nano-banana-pro', {model:'nano-banana-pro', stableMax:13}],
  ['nano-banana-2.1-V', {model:'nano-banana-2.1', stableMax:9}],
])
const sizes = new Map([
  ['1:1',[1024,1024]], ['2:3',[848,1264]], ['3:2',[1264,848]],
  ['3:4',[896,1200]], ['4:3',[1200,896]], ['4:5',[928,1152]],
  ['5:4',[1152,928]], ['9:16',[768,1376]], ['16:9',[1376,768]], ['21:9',[1584,672]],
])
const scale = new Map([['1K',1],['2K',2],['4K',4]])
const dataImage = /^data:image\/(png|jpeg|webp);base64,([a-zA-Z0-9+/]+={0,2})$/

function seedreamRequest(fields, limit) {
  const special = fields.model === 'seedream-5.5'
  const {prompt, size, n} = fields
  const key = special ? 'images' : 'image'
  const allowed = ['model', 'prompt', 'size', 'n', key, 'response_format', ...(special ? ['resolution','quality'] : [])]
  const refs = Object.hasOwn(fields,key) ? fields[key] : []
  if (Object.keys(fields).some(k => !allowed.includes(k)) || n !== 1 ||
      ![undefined,'b64_json'].includes(fields.response_format) || typeof size !== 'string' ||
      typeof prompt !== 'string' || !prompt.trim() || prompt.length > (special ? 32768 : 65536) ||
      !Array.isArray(refs) || refs.length > (special ? 9 : 10)) throw Error('BAD_REQUEST')
  if (special) {
    if (!['1K','2K'].includes(fields.resolution) || fields.quality !== 'auto' ||
        !['auto','1:1','16:9','9:16','4:3','3:4','3:2','2:3','21:9'].includes(size)) throw Error('BAD_REQUEST')
  } else if (!['1K','1.5K','2K'].includes(size)) {
    if (!/^[1-9]\d{0,4}x[1-9]\d{0,4}$/.test(size)) throw Error('BAD_REQUEST')
    const [w,h] = size.split('x').map(Number)
    if (w*h < 921600 || w*h > 4624220 || w/h > 16 || h/w > 16) throw Error('BAD_REQUEST')
  }
  let total = 0
  for (const ref of refs) {
    if (typeof ref !== 'string' || (total += ref.length) > limit) throw Error('BAD_REQUEST')
    const b64 = dataImage.exec(ref)?.[2]
    if (!b64 || (special && Buffer.from(b64,'base64').length > 20*1024*1024)) throw Error('BAD_REQUEST')
  }
  return {path: special && refs.length ? '/v1/images/edits' : '/v1/images/generations',
    body: {...fields, response_format:'b64_json'}}
}

function bananaRequest(fields, limit) {
  if (['seedream-5.5','seedream-v5.5'].includes(fields?.model)) return seedreamRequest(fields, limit)
  const line = lines.get(fields?.model)
  if (!line) return null
  const {ratio,tier,prompt,images} = fields
  if (Object.keys(fields).length !== 5 || !sizes.has(ratio) || !scale.has(tier) ||
      typeof prompt !== 'string' || !prompt.trim() || prompt.length > (line.stableMax ? 32768 : 65536) ||
      !Array.isArray(images) || images.length > (line.stableMax ?? 16)) throw Error('BAD_REQUEST')
  let total = 0
  for (const image of images) {
    if (typeof image !== 'string' || (total += image.length) > limit) throw Error('BAD_REQUEST')
    const data = dataImage.exec(image)?.[2]
    if (!data || (line.stableMax && Buffer.from(data,'base64').length > 20*1024*1024)) throw Error('BAD_REQUEST')
  }
  const path = '/v1/images/generations'
  if (line.stableMax) {
    return {
      path: images.length ? '/v1/images/edits' : path,
      body: {model:line.model, prompt, size:ratio, resolution:tier, ...(images.length ? {images} : {})},
    }
  }
  const size = sizes.get(ratio).map(side => side * scale.get(tier)).join('x')
  return {path, body:{
    model:line.model + (tier === '4K' ? '-4K' : ''), prompt, size, n:1,
    aspect_ratio:ratio, aspectRatio:ratio, imageSize:tier,
    ...(images.length ? {image:images[0],images,reference_image:images[0],reference_images:images} : {}),
  }}
}

async function download(value, request, signal, remaining) {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(15000)])
  const response = await readVisionaryResult(value, deadline, (url,init) => request(url,{...init,method:'GET'}))
  const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (!response.ok || !['image/png','image/jpeg','image/webp'].includes(mime)) {
    await response.body?.cancel()
    throw Error()
  }
  const chunks = []
  let bytes = 0
  for await (const chunk of response.body) {
    bytes += chunk.byteLength
    if (Math.ceil(bytes/3)*4 > remaining) throw Error()
    chunks.push(chunk)
  }
  if (!bytes) throw Error()
  return {mime,b64:Buffer.concat(chunks,bytes).toString('base64')}
}

async function bananaResult(payload,request,signal,limit) {
  if (!Array.isArray(payload?.data) || !payload.data.length || payload.data.length > 32) throw Error()
  const images = []
  let remaining = limit
  for (const item of payload.data) {
    signal.throwIfAborted()
    const value = item?.b64_json || item?.url
    if (typeof value !== 'string') throw Error()
    const match = dataImage.exec(value)
    let image
    if (match) image = {mime:'image/'+match[1],b64:match[2]}
    else if (item.b64_json && /^[A-Za-z0-9+/]+={0,2}$/.test(value)) image = {mime:'image/png',b64:value}
    else image = await download(value,request,signal,remaining)
    remaining -= image.b64.length
    if (remaining < 0) throw Error()
    images.push(image)
  }
  return {images,partial:false}
}
module.exports = {bananaRequest,bananaResult}
