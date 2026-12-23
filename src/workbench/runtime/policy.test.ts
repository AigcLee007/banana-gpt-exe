import { createRequire } from 'node:module'
import { expect, it } from 'vitest'

const { verdict, evaluate } = createRequire(import.meta.url)('../../../electron/workbench/policy.cjs')
const request = { mode: 'agent', permission: 'default', tool: 'read' }
const gates = {
  project: true, workspace: true, account: true, model: true,
  system: true, budget: true, sandbox: true,
}

it('requires every main-process check even if input claims authorization', () => {
  expect(evaluate(request, gates)).toBe('allow')
  for (const key of Object.keys(gates)) {
    for (const value of [false, undefined, 1]) {
      expect(evaluate({ ...request, allowed: true }, { ...gates, [key]: value })).toBe('deny')
    }
  }
  expect(evaluate({ ...request, allowed: true })).toBe('deny')
})

it('fails closed on unknown modes, permissions and tools', () => {
  for (const change of [{ mode: 'chat' }, { mode: 'other' }, { permission: 'all' }, { tool: 'other' }]) {
    expect(verdict({ ...request, allowed: true, ...change })).toBe('deny')
  }
})

it('only allows automatic reads within the granted scope', () => {
  for (const tool of ['read', 'list', 'diff']) {
    expect(evaluate({ ...request, tool, mode: 'plan', permission: 'readOnly' }, gates)).toBe('allow')
    expect(evaluate({ ...request, tool, permission: 'ask' }, gates)).toBe('ask')
  }
})

it.each(['patch', 'shell', 'gitWrite', 'network', 'browser', 'desktop', 'media', 'mcp', 'export'])(
  'requires individual review for %s and never overrides plan or read-only mode', tool => {
    const action = { ...request, tool }
    expect(evaluate(action, gates)).toBe('ask')
    expect(evaluate({ ...action, mode: 'code', permission: 'ask' }, gates)).toBe('ask')
    expect(evaluate({ ...action, mode: 'plan' }, gates)).toBe('deny')
    expect(evaluate({ ...action, permission: 'readOnly' }, gates)).toBe('deny')
  },
)
