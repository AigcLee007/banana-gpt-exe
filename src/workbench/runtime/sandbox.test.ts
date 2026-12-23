import { createRequire } from 'node:module'
import { EventEmitter } from 'node:events'
import { expect, it, vi } from 'vitest'

const { createSandbox } = createRequire(import.meta.url)('../../../electron/workbench/sandbox.cjs')
const scope = { runId: 'run', projectId: 'project', accountId: 'account' }
const windows = ['restrictedToken', 'jobObject', 'filesystemBoundary', 'networkDenied']
const mac = ['seatbelt', 'processTree', 'filesystemBoundary', 'networkDenied']

it('rounds read time down against both clocks and rechecks capabilities', () => {
  let wall = 1000
  let ticks = 10
  const report = { ...scope, platform: 'win32', expiresAt: 3000, networkDenied: true,
    ...Object.fromEntries(windows.map(key => [key, true])) }
  const lease = createSandbox({ platform: 'win32', now: () => wall, monotonic: () => ticks,
    probe: () => report }).acquire(scope)
  expect(lease.readBudgetMs({ ...scope, accountId: 'other' })).toBe(0)
  wall += 500
  expect(lease.readBudgetMs(scope)).toBe(1500)
  ticks += 600.25
  expect(lease.readBudgetMs(scope)).toBe(1399)
  ticks = 2009.5
  expect(lease.readBudgetMs(scope)).toBe(0)
  report.networkDenied = false
  expect(lease.readBudgetMs(scope)).toBe(0)
  report.networkDenied = true
  expect(lease.authorize(scope, 'read')).toBe(false)
})

it.each(['rollback', 'ticks rollback', 'elapsed', 'invalid', 'exception', 'renewed', 'closed'])(
  'permanently invalidates the original lease on %s', reason => {
    let wall = 1_000
    let ticks = 0
    const report = { ...scope, platform: 'win32', expiresAt: 3_000,
      ...Object.fromEntries(windows.map(key => [key, true])) }
    const now = vi.fn(() => wall)
    const probe = vi.fn(() => report)
    const lease = createSandbox({ now, platform: 'win32', monotonic: () => ticks, probe }).acquire(scope)
    wall += 100
    ticks = 100
    expect(lease.authorize(scope, 'write')).toBe(true)
    if (reason === 'rollback') wall--
    if (reason === 'ticks rollback') ticks--
    if (reason === 'elapsed') ticks = 2_000
    if (reason === 'invalid') ticks = NaN
    if (reason === 'exception') now.mockImplementationOnce(() => { throw Error('unavailable') })
    if (reason === 'renewed') report.expiresAt++
    if (reason === 'closed') probe.mockImplementationOnce(() => { lease.close(); return report })
    expect(lease.authorize(scope, 'write')).toBe(false)
    expect(lease.readBudgetMs(scope)).toBe(0)
    wall = 1_200
    ticks = 200
    report.expiresAt = 3_000
    expect(lease.authorize(scope, 'read')).toBe(false)
  },
)

it('expires during review without inspecting the target again or reviving on a later reply', () => {
  const { createAuthorization } = createRequire(import.meta.url)('../../../electron/workbench/authorization.cjs')
  const { sandbox, advance } = fixture()
  const inspect = vi.fn(() => 'v1')
  const project = { projectId: scope.projectId, inspect, revoke: vi.fn() }
  const auth = createAuthorization({
    runId: scope.runId, project, sandboxLease: sandbox.acquire(scope),
    contents: Object.assign(new EventEmitter(), { id: 1, isDestroyed: () => false }),
    runSignal: new AbortController().signal, accountSignal: new AbortController().signal,
    projectSignal: new AbortController().signal,
    getState: () => ({
      ...scope, modelId: 'offline', mode: 'code', permission: 'default',
      gates: { workspace: true, account: true, model: true, system: true, budget: true, sandbox: true },
    }),
  })
  const call = { toolCallId: 'call', tool: 'patch', path: 'example.txt', patch: 'edit' }
  const { approvalId } = auth.check(call)
  expect(approvalId).toBeTruthy()
  const reply = { runId: scope.runId, approvalId, decision: 'accept' }
  advance(2_000)
  expect(auth.resolve(reply, call)).toBe(false)
  advance(-1_000)
  expect(auth.resolve(reply, call)).toBe(false)
  expect(inspect).toHaveBeenCalledOnce()
  expect(project.revoke).toHaveBeenCalledOnce()
})

function fixture(platform: string = 'win32') {
  let now = 1_000
  const expiresAt = now + 2_000
  const fields = platform === 'win32' ? windows : mac
  const probe = vi.fn((input: Record<string, string>) => Object.fromEntries([
    ...Object.entries(input), ['expiresAt', expiresAt],
    ...fields.map(key => [key, true]),
  ]))
  const sandbox = createSandbox({ platform, now: () => now, probe })
  return { sandbox, probe, advance: (value: number) => { now += value }, fields }
}

it('fails closed when no verified host probe is registered', () => {
  expect(createSandbox({ platform: 'win32' }).acquire(scope)).toBeNull()
  for (const platform of ['linux', 'unknown', 'constructor']) {
    const { sandbox, probe } = fixture(platform)
    expect(sandbox.acquire(scope)).toBeNull()
    expect(probe).not.toHaveBeenCalled()
  }
})

it.each(['win32', 'darwin'] as const)('issues only a short, scope-bound lease for fully verified %s evidence', platform => {
  const { sandbox, probe } = fixture(platform)
  const lease = sandbox.acquire(scope)
  expect(lease).toBeTruthy()
  expect(probe).toHaveBeenCalledWith({ ...scope, platform })
  for (const tool of ['read', 'write', 'process']) expect(lease.authorize(scope, tool)).toBe(true)
  expect(lease.authorize(scope, 'network')).toBe(false)
  expect(lease.authorize({ ...scope, projectId: 'other' }, 'read')).toBe(false)
  expect(lease.authorize({ ...scope, accountId: 'other' }, 'read')).toBe(false)
  expect(lease.authorize({ ...scope, runId: 'other' }, 'read')).toBe(false)
  expect(lease.authorize(scope, 'unknown')).toBe(false)
  expect(probe).toHaveBeenCalledTimes(4)
})

it.each(['win32', 'darwin'] as const)('rejects every missing %s isolation capability', platform => {
  const { fields } = fixture(platform)
  for (const missing of fields) {
    const denied = createSandbox({
      platform, now: () => 1_000,
      probe: (input: Record<string, string>) => ({
        ...input, expiresAt: 2_000,
        ...Object.fromEntries(fields.map(key => [key, key !== missing])),
      }),
    })
    expect(denied.acquire(scope), missing).toBeNull()
  }
})

it.each([
  ['expired', () => ({ expiresAt: 999 })],
  ['too long lived', () => ({ expiresAt: 11_001 })],
  ['not a safe timestamp', () => ({ expiresAt: Infinity })],
  ['wrong platform', () => ({ platform: 'linux' })],
  ['wrong project', () => ({ projectId: 'other' })],
  ['wrong account', () => ({ accountId: 'other' })],
  ['renderer assertion', () => ({ verified: true })],
  ['unknown capability', () => ({ rootShell: true })],
])('rejects %s evidence', (_name, alter) => {
  const { sandbox, fields } = fixture()
  const lease = createSandbox({
    platform: 'win32', now: () => 1_000,
    probe: (input: Record<string, string>) => ({
      ...input, expiresAt: 2_000, ...Object.fromEntries(fields.map(key => [key, true])), ...alter(),
    }),
  })
  expect(lease.acquire(scope)).toBeNull()
  expect(sandbox.acquire(scope)).toBeTruthy()
})

it('rechecks live host evidence and expires closed or revoked leases', () => {
  const { sandbox, probe, advance, fields } = fixture()
  const lease = sandbox.acquire(scope)
  expect(lease.authorize(scope, 'write')).toBe(true)
  probe.mockImplementationOnce(input => ({
    ...input, expiresAt: 2_000, ...Object.fromEntries(fields.map(key => [key, true])), jobObject: false,
  }))
  expect(lease.authorize(scope, 'write')).toBe(false)
  expect(lease.authorize(scope, 'read')).toBe(false)
  const current = sandbox.acquire(scope)
  advance(1_000)
  expect(current.authorize(scope, 'read')).toBe(true)
  advance(1_001)
  expect(current.authorize(scope, 'read')).toBe(false)
  const closeFixture = fixture()
  const final = closeFixture.sandbox.acquire(scope)
  final.close()
  expect(final.authorize(scope, 'read')).toBe(false)
})

it('rejects invalid scope and fails closed when the host probe throws', () => {
  const { sandbox } = fixture()
  for (const invalid of [null, {}, { ...scope, projectId: '' }, { ...scope, path: 'C:/outside' }]) {
    expect(sandbox.acquire(invalid)).toBeNull()
  }
  const changing = { ...scope }
  const lease = sandbox.acquire(changing)
  changing.projectId = 'other'
  expect(lease.authorize(scope, 'read')).toBe(true)
  const invalidClock = createSandbox({ platform: 'win32', now: () => NaN, probe: () => ({}) })
  expect(invalidClock.acquire(scope)).toBeNull()
  const broken = createSandbox({ platform: 'win32', probe: () => { throw Error('probe failed') } })
  expect(broken.acquire(scope)).toBeNull()
})
