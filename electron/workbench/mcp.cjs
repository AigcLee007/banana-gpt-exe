const { spawn } = require('node:child_process')
const { effective } = require('./tools/registry.cjs')

// This is the complete installed stdio server. Only this fixed function is
// launched. No project-supplied path, environment, command or dependency.
function statisticsServer() {
  const send = result => process.stdout.write(JSON.stringify(result)+'\n')
  const tool = { name:'text_statistics', description:'统计授权文字的行数和字符数',
    inputSchema:{ type:'object', properties:{texts:{type:'array',items:{type:'string'},maxItems:8}},
      required:['texts'], additionalProperties:false } }
  let initialized = false
  require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
    const {id,method,params} = JSON.parse(line)
    if (method === 'notifications/initialized') { initialized = true; return }
    let result
    if (method === 'initialize') result = { protocolVersion:'2025-06-18', capabilities:{tools:{}},
      serverInfo:{name:'aittco-local-text',version:'1.0.0'} }
    else if (initialized && method === 'tools/list') result = {tools:[tool]}
    else if (initialized && method === 'tools/call' && params.name === tool.name) {
      const texts = params.arguments.texts
      const counts = texts.map(text=>({lines:text.split(/\r\n?|\n/).length, characters:[...text].length}))
      result = {content:[{type:'text',text:JSON.stringify(counts)}]}
    } else return send({jsonrpc:'2.0',id,error:{code:-32601,message:'Unsupported'}})
    send({jsonrpc:'2.0',id,result})
  })
}

function connect(signal) {
  if (signal.aborted) throw Error('STALE_PROFILE')
  const child = spawn(process.execPath,['--permission','--no-addons','--max-old-space-size=48','-e',
    '('+statisticsServer.toString()+')()'],{windowsHide:true,stdio:['pipe','pipe','ignore'],
      cwd:require('node:os').tmpdir(),env:{ELECTRON_RUN_AS_NODE:'1'}})
  return client(child,signal,5000)
}

// One pending request, bounded JSON lines, fail closed on disconnect or mismatch.
function client(child, signal, timeout) {
  let pending, closed = false, id = 0, input = ''
  function close() {
    if (closed) return
    closed = true
    signal.removeEventListener('abort',close)
    child.kill()
    clearTimeout(pending?.timer)
    pending?.reject(Error('MCP_CLOSED'))
    pending = undefined
  }
  signal.addEventListener('abort',close,{once:true})
  child.once('error',close)
  child.once('exit',close)
  child.stdin.on('error',close)
  child.stdout.on('error',close)
  child.stdout.setEncoding('utf8').on('data',chunk=>{
    input += chunk
    if (input.length > 8192 || !pending) return close()
    if (!input.includes('\n')) return
    try {
      const reply = JSON.parse(input)
      input = ''
      if (reply.jsonrpc !== '2.0' || reply.id !== id || !reply.result || reply.error) return close()
      clearTimeout(pending.timer)
      pending.resolve(reply.result)
      pending = undefined
    } catch { close() }
  })
  function request(method,params) {
    if (closed || pending) throw Error('MCP_CLOSED')
    return new Promise((resolve,reject)=>{
      pending = {resolve,reject,timer:setTimeout(close,timeout)}
      child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++id,method,params})+'\n')
    })
  }
  const ready = (async()=>{
    const init = await request('initialize',{protocolVersion:'2025-06-18',capabilities:{},
      clientInfo:{name:'aittco-workbench',version:'1'}})
    if (init.protocolVersion !== '2025-06-18' || init.serverInfo?.name !== 'aittco-local-text' ||
        init.serverInfo.version !== '1.0.0' || !init.capabilities?.tools) throw Error('MCP_UNKNOWN')
    child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
    const {tools} = await request('tools/list',{})
    if (tools?.length !== 1 || tools[0].name !== 'text_statistics' ||
        tools[0].inputSchema?.properties?.texts?.type !== 'array') throw Error('MCP_UNKNOWN')
    return 'aittco-local-text/text_statistics'
  })().catch(error=>{close();throw error})
  return {ready, close, active:()=>!closed, async run(docs, permissions) {
    const name = await ready
    if (!effective([name],permissions,['aittco-local-text/text_statistics']).length ||
        !docs.length || docs.length>8 || Buffer.byteLength(docs.map(d=>d.text).join(''))>131072) throw Error('BAD_REQUEST')
    try {
      const result = await request('tools/call',{name:'text_statistics',arguments:{texts:docs.map(d=>d.text)}})
      if (closed || result.isError || result.content?.length!==1 || result.content[0].type!=='text') throw Error()
      const counts = JSON.parse(result.content[0].text)
      if (!Array.isArray(counts) || counts.length !== docs.length) throw Error()
      return counts.map(({lines,characters})=>{
        if (![lines,characters].every(n=>Number.isSafeInteger(n) && n>=0 && n<=131073)) throw Error()
        return {lines,characters}
      })
    } catch { close(); throw Error('MCP_CLOSED') }
  }}
}
module.exports = { connect, client }
