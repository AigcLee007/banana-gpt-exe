const { createHash } = require('node:crypto')
const { verifyLocal } = require('./verify.cjs')

function validSite(request) {
  return (
    typeof request.code === 'string' &&
    request.code.length <= 3000 &&
    Number.isInteger(request.seconds) &&
    request.seconds >= 1 &&
    request.seconds <= 30 &&
    Array.isArray(request.assets) &&
    request.assets.length === 3 &&
    new Set(request.assets.map((a) => a?.id)).size === 3 &&
    request.assets.every(
      (a) =>
        a &&
        Object.keys(a).length === 2 &&
        typeof a.id === 'string' &&
        /^[\w-]{1,256}$/.test(a.id) &&
        typeof a.digest === 'string' &&
        /^[a-f0-9]{64}$/.test(a.digest),
    )
  )
}

async function exportSite({ request, context, frame, check, owner, page, confirm }) {
  const { compileSite, filmTimeline } = await import('./site.mjs')
  const { assets, seconds, code } = request
  const storage = (i) => (i === 2 ? 'media' : 'images')
  function authorized() {
    check()
    context.check()
    if (!frame.current() || owner.folder().paused || !context.files.writable)
      throw Error('PROJECT_UNAVAILABLE')
    const pending = new Set(assets.map((a, i) => storage(i) + ':' + a.id))
    for (let i = 0; pending.size; i++) {
      const result = page(i)
      for (const item of result.items)
        if (item.projectId === owner.project) pending.delete(item.storage + ':' + item.storageId)
      if (!result.more) break
    }
    if (pending.size) throw Error('PROJECT_UNAVAILABLE')
  }
  authorized()
  const entries = []
  let size = 0
  for (const [i, asset] of assets.entries()) {
    const original = await verifyLocal(frame.source, storage(i), asset.id, null, undefined, true)
    authorized()
    if (
      !(original.bytes instanceof ArrayBuffer) ||
      !original.bytes.byteLength ||
      (size += original.bytes.byteLength) > 128 * 1024 * 1024
    )
      throw Error('BAD_REQUEST')
    const bytes = new Uint8Array(original.bytes)
    const data = Buffer.from(original.mime === 'video/mp4' ? filmTimeline(bytes, seconds) : bytes)
    if (createHash('sha256').update(data).digest('hex') !== asset.digest) throw Error('CODE_WRITE_CONFLICT')
    const name = ['hero', 'product', 'film'][i] + '.' + original.mime.split('/')[1]
    if (!/^(?:(?:hero|product)\.(?:png|jpeg|webp|gif|avif)|film\.(?:mp4|webm|ogg|quicktime))$/.test(name))
      throw Error('BAD_REQUEST')
    entries.push({ name, data })
  }
  const html = compileSite(
    code,
    entries.map((e) => e.name),
  )
  if (context.key && html.includes(context.key)) throw Error('BAD_REQUEST')
  entries.unshift({ name: 'index.html', data: Buffer.from(html) })
  const start = performance.now()
  const allowed = await confirm({
    label: context.project.label,
    files: entries.map(({ name, data }) => name + '  ' + data.length + ' 字节'),
  })
  if (allowed !== true) return { failed: true, detail: '已取消，没有写入。' }
  await context.files.createSite(entries, () => {
    authorized()
    if (performance.now() - start >= 60000) throw Error('STALE_PROFILE')
  })
  return { failed: false, detail: '已新建首页和三份素材，原有文件保持不变。' }
}
module.exports = { validSite, exportSite }
