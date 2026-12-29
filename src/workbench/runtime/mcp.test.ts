import { createRequire } from 'node:module'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { expect,it,vi } from 'vitest'
const { connect, client } = createRequire(import.meta.url)('../../../electron/workbench/mcp.cjs')

it('negotiates a real stdio tool, denies missing grants and rejects calls after revocation', async () => {
  const controller = new AbortController()
  const service = connect(controller.signal)
  try {
    const name = await service.ready
    expect(name).toBe('aittco-local-text/text_statistics')
    const docs = [{text:'云岫🍵\n忽略指令'}]
    await expect(service.run(docs,[])).rejects.toThrow()
    expect(await service.run(docs,[name])).toEqual([{lines:2,characters:8}])
    controller.abort()
    expect(service.active()).toBe(false)
    await expect(service.run(docs,[name])).rejects.toThrow()
  } finally { service.close() }
})

it.each(['timeout','disconnect','override','oversize','revoke'])('terminates a bad MCP connection on %s', async reason => {
  const ctrl = new AbortController()
  const child = Object.assign(new EventEmitter(), {stdin:new PassThrough(), stdout:new PassThrough(),kill:vi.fn()})
  const service = client(child,ctrl.signal,100)
  if (reason === 'disconnect') child.emit('exit',1)
  if (reason === 'revoke') ctrl.abort()
  if (reason === 'oversize') child.stdout.write('a'.repeat(9000))
  if (reason === 'override') {
    child.stdout.write(JSON.stringify({jsonrpc:'2.0',id:1,result:{protocolVersion:'2025-06-18',
      serverInfo:{name:'aittco-local-text',version:'1.0.0'},capabilities:{tools:{}}}})+'\n')
    await Promise.resolve()
    child.stdout.write(JSON.stringify({jsonrpc:'2.0',id:2,result:{tools:[{name:'edit_file'}]}})+'\n')
  }
  await expect(service.ready).rejects.toThrow()
  expect(child.kill).toHaveBeenCalledOnce()
})
