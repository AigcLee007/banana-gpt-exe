const { origin, readJson, validH3Submission } = require('./transport.cjs')

const maxBytes = 128 * 1024 * 1024
const id = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(value)
const exact = (obj, ...keys) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
  Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj, k))

function validLookup(task) {
  return exact(task, 'localId', 'profileId') && id(task.localId) && id(task.profileId) && task.profileId !== 'portal-managed'
}

function validFrames(content, prompt) {
  if (!Array.isArray(content) || ![2,3].includes(content.length) ||
      !exact(content[0], 'type', 'text') || content[0].type !== 'text' || content[0].text !== prompt) return false
  let size = 0
  for (let i = 1; i < content.length; i++) {
    const frame = content[i]
    const url = frame?.image_url?.url
    if (!exact(frame, 'type', 'role', 'image_url') || frame.type !== 'image_url' ||
        frame.role !== (i === 1 ? 'first_frame' : 'last_frame') || !exact(frame.image_url, 'url') ||
        typeof url !== 'string' || (size += url.length) > maxBytes ||
        !/^data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/]+=*$/i.test(url)) return false
  }
  return true
}

function validPost(task) {
  const multipart = Array.isArray(task?.files)
  const selected = task && Object.hasOwn(task, 'accountId')
  if (!exact(task, 'localId','profileId',selected ? 'accountId' : 'apiKey','payload', ...(multipart ? ['files'] : []))) return false
  if (selected) {
    if (task.profileId !== 'workbench' || !id(task.localId) || !id(task.accountId)) return false
  } else if (!validH3Submission({localId:task.localId, profileId:task.profileId, apiKey:task.apiKey, remoteId:null})) return false
  const body = task.payload
  if (!exact(body,'model','prompt','seconds','metadata') || body.model !== 'MiniMax-H3' ||
      typeof body.prompt !== 'string' || body.prompt.length > 65536 ||
      !Number.isInteger(body.seconds) || body.seconds < 4 || body.seconds > 30) return false
  const meta = body.metadata
  if (!['480P','720P','768P','1080P','2K'].includes(meta?.resolution) ||
      !['adaptive','21:9','16:9','4:3','1:1','3:4','9:16'].includes(meta.ratio)) return false
  if (!exact(meta,'resolution','ratio')) {
    return !multipart && exact(meta,'resolution','ratio','content') && validFrames(meta.content, body.prompt)
  }
  if (!multipart) return true
  const limits = {reference_image:9, reference_audio:3, reference_video:3}
  let total = 0
  if (!task.files.length || task.files.length > 15) return false
  for (const file of task.files) {
    if (!exact(file,'field','name','mime','bytes') || typeof file.field !== 'string' ||
        !Object.hasOwn(limits,file.field) || --limits[file.field] < 0 ||
        typeof file.name !== 'string' || !/^[a-z0-9_.-]{1,270}$/i.test(file.name) ||
        typeof file.mime !== 'string' || !/^(image|video|audio)\/[a-z0-9.+-]+$/i.test(file.mime) ||
        !file.mime.startsWith(file.field.slice(10) + '/') ||
        !(file.bytes instanceof Uint8Array) || !file.bytes.length || (total += file.bytes.length) > maxBytes) return false
  }
  return true
}

function buildBody({payload, files}, headers) {
  if (!files) {
    headers['Content-Type'] = 'application/json'
    return JSON.stringify(payload)
  }
  const form = new FormData()
  for (const [field, value] of Object.entries(payload)) {
    form.append(field, field === 'metadata' ? JSON.stringify(value) : String(value))
  }
  for (const file of files) form.append(file.field, new Blob([file.bytes], {type:file.mime}), file.name)
  return form
}

function createSubmissions(vault, request, lifetime, sourceFor, selectedKey) {
  const active = new Map()
  return {
    cancelH3(localId) {
      if (!id(localId)) throw Error('BAD_REQUEST')
      active.get(localId)?.abort()
    },
    h3Receipt(ids) {
      if (!validLookup(ids)) throw Error('BAD_REQUEST')
      return vault.h3Receipt(ids)
    },
    async submitH3(task) {
      if (!validPost(task) || lifetime.aborted) throw Error('BAD_REQUEST')
      const {localId, profileId, accountId} = task
      const apiKey = accountId ? selectedKey(accountId) : task.apiKey
      const headers = { Authorization:'Bearer ' + apiKey }
      const body = buildBody(task, headers)
      const controller = new AbortController()
      const deadline = AbortSignal.timeout(120000)
      const signal = AbortSignal.any([controller.signal, lifetime, deadline])
      vault.sealTask(sourceFor({localId, profileId, remoteId:null}), apiKey)
      let fresh
      try { fresh = vault.reserveH3(localId) } catch { throw Error('H3_STORAGE_FAILED') }
      if (!fresh) throw Error('H3_RESULT_UNKNOWN')
      active.set(localId, controller)
      try {
        const response = await request(origin + '/v1/videos', {
          method:'POST', redirect:'error', credentials:'omit', headers, body, signal,
        })
        if (!response.ok || response.redirected) {
          await response.body?.cancel().catch(() => {})
          if (!response.redirected && response.status >= 400 && response.status < 500 && response.status !== 408) {
            return {rejected:response.status}
          }
          throw Error()
        }
        const data = await readJson(response, deadline, 'BAD_VIDEO')
        if (!id(data?.id)) throw Error()
        // Even if local storage fills up, deliver the known remote ID to the renderer.
        try { vault.saveReceipt(task, data.id) } catch {}
        const result = {remoteTaskId:data.id, status:data.status === 'in_progress' ? 'running' : 'queued'}
        // Bind only the key actually used for this POST, even after a disconnect.
        if (accountId) {
          try { result.sealedH3 = vault.sealTask(sourceFor({localId, profileId, remoteId:data.id}), apiKey) }
          catch { /* Return the accepted ID for explicit reauthorization. */ }
        }
        return result
      } catch {
        throw Error('H3_RESULT_UNKNOWN')
      } finally {
        active.delete(localId)
      }
    },
  }
}
module.exports = { createSubmissions, validLookup, validPost, validLocalId:id }
