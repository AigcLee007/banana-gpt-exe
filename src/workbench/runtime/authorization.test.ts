import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import { expect, it, vi } from 'vitest'

const { createAuthorization } = createRequire(import.meta.url)('../../../electron/workbench/authorization.cjs')
const patch = { toolCallId: 'call', tool: 'patch', path: 'a.txt', patch: 'change' }
const read = { toolCallId: 'read', tool: 'read', path: 'a.txt' }

function setup(permission = 'default') {
  const contents = Object.assign(new EventEmitter(), { id: 7, isDestroyed: () => false })
  const project = {
    projectId: 'project', revoke: vi.fn(),
    inspect: vi.fn((path: string): string | null => path === 'a.txt' ? 'v1' : null),
  }
  const state = {
    projectId: 'project', accountId: 'account', mode: 'code', permission, modelId: 'model',
    gates: { workspace: true, account: true, model: true, system: true, budget: true, sandbox: true },
  }
  const run = new AbortController()
  const account = new AbortController()
  const selection = new AbortController()
  const sandboxLease = { authorize: vi.fn(() => true), close: vi.fn() }
  const options = {
    runId: 'run', contents, project, getState: vi.fn(() => state),
    runSignal: run.signal, accountSignal: account.signal, projectSignal: selection.signal,
    sandboxLease,
  }
  const auth = createAuthorization(options)
  const ask = () => {
    const result = auth.check(patch)
    expect(result.verdict).toBe('ask')
    expect(result.approvalId).toBeTruthy()
    return { approvalId: result.approvalId, runId: 'run', decision: 'accept' }
  }
  return { auth, ask, state, project, contents, options, run, account, selection, sandboxLease }
}

function reviewedRead() {
  const context = setup('ask')
  const { approvalId } = context.auth.check(read)
  const reply = { runId: 'run', approvalId, decision: 'accept' }
  const take = context.auth.prepareRead(reply, read)
  expect(typeof take).toBe('function')
  expect(context.auth.prepareRead(reply, read)).toBeNull()
  return { ...context, take }
}

it('permits one final check only for the reviewed read', () => {
  const { take } = reviewedRead()
  expect(take()).toBe(true)
  expect(take()).toBe(false)
  const { auth, ask } = setup()
  const reply = ask()
  expect(auth.prepareRead(reply, patch)).toBeNull()
  expect(auth.resolve(reply, patch)).toBe(false)
})

it.each(['run', 'account', 'selection', 'version', 'budget', 'lease', 'during-inspect'] as const)(
  'rejects a reviewed read when %s changes before handoff', reason => {
    const context = reviewedRead()
    const { take, state, project, sandboxLease } = context
    if (reason === 'version') project.inspect.mockReturnValueOnce('v2')
    else if (reason === 'budget') state.gates.budget = false
    else if (reason === 'lease') sandboxLease.authorize.mockReturnValueOnce(false)
    else if (reason === 'during-inspect') project.inspect.mockImplementationOnce(() => {
      sandboxLease.authorize.mockReturnValueOnce(false)
      return 'v1'
    })
    else context[reason].abort()
    expect(take()).toBe(false)
    state.gates.budget = true
    expect(take()).toBe(false)
  },
)

it('builds the review from trusted state and the actual file, and consumes it once', () => {
  const { auth, ask } = setup()
  expect(auth.check(read)).toEqual({ verdict: 'allow' })
  const reply = ask()
  expect(auth.resolve(reply, patch)).toBe(true)
  expect(auth.resolve(reply, patch)).toBe(false)
  expect(auth.check(patch).verdict).toBe('deny')
  expect(setup().auth.resolve(reply, patch)).toBe(false)
})

it('does not trust extra input, paths, tools or missing checks', () => {
  const { auth, state } = setup()
  for (const call of [
    null, { ...read, allowed: true }, { ...read, path: '../other' }, { ...read, tool: 'shell' },
    { ...patch, accountId: 'fake' }, { ...patch, patch: {} }, { ...read, toolCallId: '' },
  ]) expect(auth.check(call)).toEqual({ verdict: 'deny' })
  state.gates.sandbox = false
  expect(auth.check(read).verdict).toBe('deny')
})

it('rejects missing permissions before probing file metadata', () => {
  const { state, auth, project } = setup()
  state.gates.account = false
  expect(auth.check(read).verdict).toBe('deny')
  expect(project.inspect).not.toHaveBeenCalled()
})

it('does not let a positive project check override a replaced scope', () => {
  const { state, project, ask, auth } = setup()
  const reply = ask()
  Object.assign(state.gates, { project: true })
  project.projectId = 'different'
  expect(auth.resolve(reply, patch)).toBe(false)
  expect(project.revoke).toHaveBeenCalledOnce()
})

it('uses the live host sandbox lease for each operation and closes it on revoke', () => {
  const { auth, sandboxLease, state, project } = setup()
  state.gates.sandbox = false
  expect(auth.check(read)).toEqual({ verdict: 'deny' })
  expect(sandboxLease.authorize).not.toHaveBeenCalled()
  state.gates.sandbox = true
  expect(auth.check(read)).toEqual({ verdict: 'allow' })
  expect(sandboxLease.authorize).toHaveBeenCalledWith(
    { runId: 'run', projectId: 'project', accountId: 'account' }, 'read',
  )
  sandboxLease.authorize.mockReturnValue(false)
  expect(auth.check(read).verdict).toBe('deny')
  expect(project.revoke).toHaveBeenCalledOnce()
  expect(sandboxLease.close).toHaveBeenCalledOnce()
})

it('fails closed if a sandbox lease is missing or cannot be inspected', () => {
  const context = setup()
  expect(() => createAuthorization({ ...context.options, sandboxLease: undefined })).toThrow()
  const broken = {
    ...context.options,
    sandboxLease: { authorize: () => { throw Error('probe failed') }, close() {} },
  }
  const auth = createAuthorization(broken)
  expect(auth.check(read).verdict).toBe('deny')
})

it.each(['run', 'account', 'selection'] as const)('revokes on %s abort and rejects stale creation', key => {
  const context = setup()
  const { auth, ask, contents, project, options } = context
  const reply = ask()
  context[key].abort()
  expect(auth.resolve(reply, patch)).toBe(false)
  expect(auth.check(read).verdict).toBe('deny')
  expect(project.revoke).toHaveBeenCalledOnce()
  expect(contents.eventNames()).toEqual([])
  expect(() => createAuthorization(options)).toThrow()
})

it.each(['did-start-navigation', 'render-process-gone', 'destroyed'])('revokes on %s', event => {
  const { contents, auth, ask, project } = setup()
  const reply = ask()
  contents.emit('did-start-navigation', { isMainFrame: false })
  expect(auth.check(read).verdict).toBe('allow')
  contents.emit(event, { isMainFrame: true })
  expect(auth.resolve(reply, patch)).toBe(false)
  expect(contents.eventNames()).toEqual([])
  expect(project.revoke).toHaveBeenCalledOnce()
})

it.each(['accountId', 'projectId', 'modelId', 'mode', 'permission'] as const)(
  'permanently revokes when %s changes during review', key => {
    const { auth, ask, state } = setup()
    const reply = ask()
    const old = state[key]
    state[key] = 'changed'
    expect(auth.resolve(reply, patch)).toBe(false)
    state[key] = old
    expect(auth.check(read).verdict).toBe('deny')
  },
)

it.each(['args', 'file', 'budget', 'error', 'malformed'])('consumes failed review after %s change', reason => {
  const { auth, ask, state, project, options } = setup()
  const reply = ask()
  if (reason === 'file') project.inspect.mockReturnValueOnce('v2')
  if (reason === 'budget') state.gates.budget = false
  if (reason === 'error') options.getState.mockImplementationOnce(() => { throw new Error('offline') })
  const call = reason === 'args' ? { ...patch, patch: 'other' } : reason === 'malformed' ? null : patch
  expect(auth.resolve(reply, call)).toBe(false)
  state.gates.budget = true
  expect(auth.resolve(reply, patch)).toBe(false)
})
