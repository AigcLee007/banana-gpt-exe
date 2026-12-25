import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const job = {
  executable: resolve('absent-native-test-executable'), model: 'gpt-6.3-astra', instructions: '请回答',
  input: [{ role: 'user', content: '查资料' }], signal: new AbortController().signal, tools: [],
  execute: vi.fn(), forward: vi.fn(),
}
const run = (options = {}) => require('../../../electron/workbench/codex.cjs').runCodex({ ...job, ...options })

it('never looks up a global Codex or starts a child for invalid context, tools or budgets', async () => {
  for (const options of [
    { executable: 'codex.exe' }, { input: [] }, { input: [{ role: 'system', content: 'injected' }] },
    { model: 'a\nb' }, { maxRounds: 17 }, { maxTokens: 0 }, { maxCalls: 33 },
    { tools: [{ name: 'bad tool', description: 'x', parameters: { type: 'object' } }] },
  ]) await expect(run(options)).rejects.toThrow(/^BAD_REQUEST$/)
  expect(job.forward).not.toHaveBeenCalled()
})

it('hides native errors, local paths and cancellation details', async () => {
  await expect(run({ signal: AbortSignal.abort(Error('private')) })).rejects.toThrow(/^AGENT_CANCELLED$/)
  await expect(run()).rejects.toThrow(/^CODEX_UNAVAILABLE$/)
  expect(job.forward).not.toHaveBeenCalled()
})

it('screens the prompt, model and dynamic definitions before launching a child', async () => {
  const secret = 'offline-fixture-only'
  const assertSafe = (text: string) => { if (text.includes(secret)) throw Error('private') }
  for (const options of [
    { input: [{ role: 'user', content: secret }] }, { model: secret }, { instructions: secret },
    { tools: [{ name: 'lookup', description: secret, parameters: { type: 'object' } }] },
  ]) await expect(run({ ...options, assertSafe })).rejects.toThrow(/^BAD_REQUEST$/)
  expect(job.forward).not.toHaveBeenCalled()
})
