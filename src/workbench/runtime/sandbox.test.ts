import { createRequire } from 'node:module'
import { expect, it, vi } from 'vitest'

const { createSandbox } = createRequire(import.meta.url)('../../../electron/workbench/sandbox.cjs')
const scope = { runId: 'run', projectId: 'project', accountId: 'account' }
const windows = ['restrictedToken', 'jobObject', 'filesystemBoundary', 'networkDenied']
const mac = ['seatbelt', 'processTree', 'filesystemBoundary', 'networkDenied']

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
  for (const platform of ['linux', 'unknown']) {
    const { sandbox } = fixture(platform)
    expect(sandbox.acquire(scope)).toBeNull()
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
