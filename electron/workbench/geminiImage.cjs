// Only site-owned Gemini routes. Neither a plugin path nor a URL crosses IPC.
const routes = new Map([
  ['gemini-3-pro-image-preview', '/v1beta/models/gemini-3-pro-image-preview:generateContent'],
  ['nano-banana-2.1-L', '/v1beta/models/gemini-nano-banana-2.1:generateContent'],
  ['gemini-nano-banana-3-offical', '/nano-banana/v1beta/models/gemini-nano-banana-3-offical:generateContent'],
  ['gemini-nano-banana-3', '/routek-banana3/v1beta/models/gemini-nano-banana-3:generateContent'],
])
const ratios = ['1:1','2:3','3:2','3:4','4:3','4:5','5:4','9:16','16:9','21:9']
const types = ['image/png','image/jpeg','image/webp']
const exact = (obj,...keys) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
  Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj,k))
const one = array => Array.isArray(array) && array.length === 1
const base64 = data => typeof data === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(data)

function validGemini(fields, limit) {
  if (!exact(fields,'model','payload') || !routes.has(fields.model)) return false
  const plugin = fields.model.startsWith('gemini-nano-banana-3')
  const p = fields.payload
  const config = p?.generationConfig
  const size = config?.imageConfig?.imageSize
  if (!exact(config?.imageConfig,'aspectRatio','imageSize') ||
      !ratios.includes(config.imageConfig.aspectRatio) ||
      (!['1K','2K','4K'].includes(size) && !(plugin && size === '8K')) ||
      !one(config.responseModalities) || config.responseModalities[0] !== 'IMAGE') return false

  const keys = ['contents','generationConfig']
  const configKeys = ['imageConfig','responseModalities']
  if (plugin) {
    if (exact(config.thinkingConfig,'thinkingLevel') &&
        ['minimal','medium','high'].includes(config.thinkingConfig.thinkingLevel)) configKeys.push('thinkingConfig')
    if (one(p.tools) && exact(p.tools[0],'googleSearch') && exact(p.tools[0].googleSearch)) keys.push('tools')
    if (p.transparentBackground === true && p.background === 'transparent') keys.push('transparentBackground','background')
    if (size !== '8K' && p.layer_decomposition === true && exact(p.layer_decomposition_options)) {
      keys.push('layer_decomposition','layer_decomposition_options')
    }
  }
  if (!exact(config,...configKeys) || !exact(p,...keys) || !one(p.contents) || !exact(p.contents[0],'parts')) return false
  const parts = p.contents[0].parts
  if (!Array.isArray(parts) || parts.length > 17 || !exact(parts[0],'text') ||
      typeof parts[0].text !== 'string' || !parts[0].text.trim() || parts[0].text.length > 65536) return false
  let total = 0
  for (const part of parts.slice(1)) {
    if (!exact(part,'inlineData') || !exact(part.inlineData,'mimeType','data')) return false
    const {mimeType,data} = part.inlineData
    if (!types.includes(mimeType) || typeof data !== 'string' || (total += data.length) > limit || !base64(data)) return false
  }
  return true
}

function geminiResult(payload) {
  const images = []
  const seen = new Set()
  for (const candidate of payload.candidates) {
    for (const part of candidate?.content?.parts ?? []) {
      const inline = part?.inlineData ?? part?.inline_data
      if (!inline || part.thought === true) continue
      const mime = inline.mimeType ?? inline.mime_type ?? 'image/png'
      const b64 = inline.data
      if (!types.includes(mime) || !base64(b64)) throw Error()
      if (seen.has(b64)) continue
      if (images.length >= 32) throw Error()
      seen.add(b64)
      images.push({mime,b64})
    }
  }
  if (!images.length) throw Error()
  return {images,partial:false}
}

module.exports = { geminiPath: model => routes.get(model), validGemini, geminiResult }
