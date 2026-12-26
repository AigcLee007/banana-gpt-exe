const { geminiPath, validGemini, geminiResult } = require('./geminiImage.cjs')
const { bananaRequest, bananaResult } = require('./bananaImage.cjs')
const { origin } = require('./transport.cjs')
const { validLocalId } = require('./h3Submit.cjs')
const mj = require('./midjourney.cjs')
const limit = 128 * 1024 * 1024
const outputModel = 'gpt-image-2.6-sunburst-1k'
const extendedQuality = ['gpt-image-2.5-sunburst-official','gpt-image-2.6-sunburst','gpt-image-2.6-sunburst-official',
  'gpt-image-2.6-sunburst-better','gpt-image-2.6-sunburst-better-4K',outputModel]
const models = ['gpt-image-2','gpt-image-2-official','gpt-image-2-better','gpt-image-2-better-4K',
  'gpt-image-2.5-sunburst','gpt-image-2.5-sunburst-better','gpt-image-2.5-sunburst-better-4K',...extendedQuality]
const only = (obj, keys) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
  Object.keys(obj).every(key => keys.includes(key))

function valid(job, banana) {
  if (!only(job,['localId','accountId','fields','files']) || !validLocalId(job.localId) || !validLocalId(job.accountId)) return false
  const f = job.fields
  if (mj.valid(f)) return !Object.hasOwn(job,'files')
  if (banana) return !Object.hasOwn(job,'files')
  if (geminiPath(f?.model)) return !Object.hasOwn(job,'files') && validGemini(f,limit)
  const advanced = f?.model === outputModel
  if (!only(f,['model','prompt','size','quality','output_format','moderation','response_format',
        ...(advanced ? ['complexity','output_compression'] : [])]) ||
      !models.includes(f.model) || typeof f.prompt !== 'string' || !f.prompt.trim() || f.prompt.length > 65536 ||
      typeof f.size !== 'string' || !/^(auto|[1-9]\d{1,4}x[1-9]\d{1,4})$/.test(f.size) ||
      !['auto','low','medium','high',undefined,...(extendedQuality.includes(f.model) ? ['xhigh','max'] : [])].includes(f.quality) ||
      !(advanced ? ['png','jpeg','webp'] : ['png']).includes(f.output_format) ||
      !['auto','low'].includes(f.moderation) || ![undefined,'b64_json'].includes(f.response_format)) return false
  if (f.model.includes('sunburst')) {
    const [w,h] = f.size.split('x').map(Number)
    if (!w || !h || w%16 || h%16 || Math.max(w,h) > 3840 || Math.max(w/h,h/w) > 3 ||
      w*h < 655360 || w*h > (advanced ? 1572864 : 8294400) || (f.model.endsWith('-4K') && w*h <= 4194304)) return false
  }
  if (advanced) {
    if (![undefined,'low','medium','high'].includes(f.complexity)) return false
    if (Object.hasOwn(f,'output_compression')) {
      const value = f.output_compression
      if (f.output_format === 'png' || (job.files ? typeof value !== 'string' || !/^(0|[1-9]\d?|100)$/.test(value)
        : !Number.isInteger(value) || value < 0 || value > 100)) return false
    }
  }
  if (!Object.hasOwn(job,'files')) return true
  if (!Array.isArray(job.files) || !job.files.length || job.files.length > 17) return false
  let total = 0
  for (const [index,file] of job.files.entries()) {
    if (!only(file,['field','bytes','mime']) || !(file.bytes instanceof Uint8Array) ||
        !file.bytes.length || (total += file.bytes.length) > limit) return false
    if (file.field === 'mask') {
      if (!index || index !== job.files.length - 1 || file.mime !== 'image/png') return false
    } else if (file.field !== 'image[]' || index >= 16 || !['image/png','image/jpeg','image/webp'].includes(file.mime)) return false
  }
  return true
}

function image(item, partial = false) {
  const b64 = item?.b64_json
  if (typeof b64 !== 'string' || !/^[a-zA-Z0-9+/]+={0,2}$/.test(b64)) throw Error()
  return partial ? { b64, partial, index: Number.isSafeInteger(item.partial_image_index) ? item.partial_image_index : 0 }
    : { b64, partial }
}

// Consume one preview at a time. Never expose service errors, headers or remote URLs.
async function* results(response, gemini, banana, request, signal) {
  const stream = response.headers.get('content-type')?.toLowerCase().includes('text/event-stream')
  if (stream && (gemini || banana)) throw Error()
  let text = '', total = 0
  const decoder = new TextDecoder()
  for await (const chunk of response.body) {
    if ((total += chunk.byteLength) > limit) throw Error()
    text += decoder.decode(chunk, {stream:true})
    if (!stream) continue
    const events = text.split(/\r?\n\r?\n/)
    text = events.pop()
    for (const block of events) {
      const data = block.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('\n')
      if (!data || data === '[DONE]') continue
      const event = JSON.parse(data)
      if (event.type === 'error') throw Error()
      if (['image_generation.partial_image','image_edit.partial_image'].includes(event.type)) yield image(event,true)
      if (['image_generation.completed','image_edit.completed'].includes(event.type)) {
        yield image(event)
        return
      }
    }
  }
  if (stream) throw Error()
  const payload = JSON.parse(text + decoder.decode())
  if (banana) yield await bananaResult(payload,request,signal,limit)
  else yield gemini ? geminiResult(payload) : image(payload.data?.[0])
}

function createImages(request, lifetime, selectedKey) {
  const active = new Map()
  const seen = new Set()
  function cancelImage(id) {
    const state = active.get(id)
    if (!state) return
    active.delete(id)
    clearTimeout(state.timer)
    state.controller.abort()
    void state.reader?.return().catch(() => {})
  }
  lifetime.addEventListener('abort', () => { for (const id of active.keys()) cancelImage(id) }, {once:true})

  async function nextImage(id) {
    const state = active.get(id)
    if (!state?.reader || state.reading) throw Error('BAD_REQUEST')
    state.reading = true
    try {
      const {value} = await state.reader.next()
      if (!value || state.controller.signal.aborted) throw Error()
      if (!value.partial) cancelImage(id)
      return value
    } catch {
      cancelImage(id)
      throw Error('IMAGE_RESULT_UNKNOWN')
    } finally { state.reading = false }
  }

  async function submitImage(job) {
    const banana = bananaRequest(job?.fields, limit)
    if (!valid(job, banana) || lifetime.aborted) throw Error('BAD_REQUEST')
    const {localId:id,files} = job
    if (seen.has(id)) throw Error('IMAGE_RESULT_UNKNOWN')
    const headers = {Authorization:'Bearer ' + selectedKey(job.accountId)}
    const path = geminiPath(job.fields.model)
    const fields = banana?.body ?? (path ? job.fields.payload : {...job.fields,response_format:'b64_json'})
    let body
    if (files) {
      body = new FormData()
      for (const [k,v] of Object.entries(fields)) body.append(k,v)
      files.forEach(({field,mime,bytes},i) => body.append(field,new Blob([bytes],{type:mime}),
        field === 'mask' ? 'mask.png' : 'input-' + (i+1) + '.' + mime.slice(6)))
    } else {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(fields)
    }
    const controller = new AbortController()
    const timer = setTimeout(() => cancelImage(id), 600000)
    timer.unref()
    const state = {controller,timer}
    active.set(id,state)
    seen.add(id)
    try {
      if (mj.valid(job.fields)) {
        try { return await mj.midjourney(job.fields,request,headers,controller.signal) }
        finally { cancelImage(id) }
      }
      if(!banana && !path)headers['X-Workbench-Request-Id']=id
      const response = await request(origin + (banana?.path ?? path ?? (files ? '/v1/images/edits' : '/v1/images/generations')), {
        method:'POST', redirect:'error', credentials:'omit', headers, body, signal:controller.signal,
      })
      if (controller.signal.aborted || response.redirected) throw Error()
      if (!response.ok) {
        cancelImage(id)
        if (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 409) return {rejected:response.status}
        throw Error()
      }
      state.reader = results(response, Boolean(path), Boolean(banana), request, controller.signal)
      return await nextImage(id)
    } catch {
      cancelImage(id)
      throw Error('IMAGE_RESULT_UNKNOWN')
    }
  }
  return {submitImage,nextImage,cancelImage}
}
module.exports = {createImages}
