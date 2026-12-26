const { safePath } = require('./tools/files.cjs')
const { validateCommand } = require('./tools/terminal.cjs')

const uuid = value => typeof value === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value)
const shape = (request, ...fields) => request && typeof request === 'object' && !Array.isArray(request) &&
  Object.keys(request).length === fields.length + 2 && ['selection', 'localId', ...fields].every(k => Object.hasOwn(request, k)) &&
  uuid(request.selection) && uuid(request.localId)
const validStop = request => shape(request)

// The renderer selects an operation and a relative target. It cannot provide
// an executable, switches, environment, cwd, or a previous file's contents.
function command({ kind, path }) {
  const args = kind === 'test' ? ['--test', ...(path ? [path] : [])] : kind === 'check' ? ['--check', path] : [path]
  return validateCommand({ program: 'node', args })
}
function validLocalCode(request) {
  if(request?.kind==='site')return shape(request,'kind','code','assets','seconds') &&
    require('./media/siteExport.cjs').validSite(request)
  if (request?.kind === 'edit') {
    return shape(request, 'kind', 'path', 'version', 'text') && safePath(request.path) &&
      typeof request.version === 'string' && /^(new|[a-f0-9]{64})$/.test(request.version) &&
      typeof request.text === 'string' && request.text.length <= 8000 && request.text.isWellFormed()
  }
  if (!shape(request, 'kind', 'path') || !['test', 'check', 'script'].includes(request.kind) ||
      !(request.path === '' && request.kind === 'test') && !safePath(request.path)) return false
  try { command(request); return true } catch { return false }
}

async function localCall(request, files) {
  if (!validLocalCode(request)) throw Error('BAD_REQUEST')
  const { localId: id, path, version, text } = request
  if (request.kind !== 'edit') return { id, name: 'run_command', args: command(request) }
  let find = ''
  if (version !== 'new') {
    const current = await files.read(path)
    if (current.version !== version) throw Error('CODE_WRITE_CONFLICT')
    if (current.next !== null || new Set(current.text.match(/\r\n|\r|\n/g)).size > 1) throw Error('CODE_LOCAL_EDIT')
    find = current.text
  }
  return { id, name: 'edit_file', args: { path, version, find, replace: text } }
}

module.exports = { localCall, validLocalCode, validStop }
