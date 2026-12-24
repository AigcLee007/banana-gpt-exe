import { createRequire } from 'node:module'
import { expect, it, vi } from 'vitest'
const { runTools } = createRequire(import.meta.url)('../../../electron/workbench/general.cjs')
const route = { protocol: 'messages', engines: ['general'], capabilities: ['text', 'stream', 'tools'] }
const tool = { name: 'find', parameters: { type: 'object', additionalProperties: false, required: ['q'],
  properties: { q: { type: 'string', minLength: 1 }, limit: { type: 'integer', minimum: 1, maximum: 5 } } } }
const call = { name: 'find', args: { q: 'ok' }, id: 'a' }
const reply = { text: '', calls: [call, { ...call, id: 'b' }], inputTokens: 1, outputTokens: 2 }
function fixture() {
  const execute = vi.fn(async (_call: typeof call, _signal: AbortSignal): Promise<object> => ({}))
  const turn = vi.fn().mockResolvedValue(reply)
  return { route, config: { tools: [tool], execute }, signal: new AbortController().signal,
    key: 'offline-fixture', check: vi.fn(), turn }
}
it.each([{}, { q: '' }, { q: 'ok', limit: '2' }, { q: 'ok', limit: 6 }, { q: 'ok', extra: true }])(
  'rejects the entire batch before running the first valid call when the next has %j', async args => {
    const f = fixture()
    f.turn.mockResolvedValue({ ...reply, calls: [call, { ...call, id: 'b', args }] })
    await expect(runTools(f)).rejects.toThrow('BAD_TOOL_ARGUMENTS')
    expect(f.config.execute).not.toHaveBeenCalled()
  })
it.each([[tool, tool], [{ ...tool, parameters: { type: 'object', unsupported: true } }]])(
  'rejects ambiguous or unsupported definitions before transport', async (...tools) => {
    const f = fixture()
    await expect(runTools({ ...f, config: { ...f.config, tools } })).rejects.toThrow('BAD_REQUEST')
    expect(f.turn).not.toHaveBeenCalled()
  })
