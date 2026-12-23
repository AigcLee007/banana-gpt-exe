// src/workbench/models/directory.test.ts
import { it, expect } from 'vitest'
import { createRequire } from 'node:module'
const { createDirectory } = createRequire(import.meta.url)('../../../electron/workbench/providers/directory.cjs')
it('切换凭据及服务端撤权立即生效', async () => {
  let revision = '1',
    calls = 0,
    grant = true
  const row = {
    modelId: 'a',
    displayName: 'A',
    protocol: 'responses',
    capabilities: ['text', 'stream'],
    engines: ['general'],
  }
  const dir = createDirectory(
    () => revision,
    async () => {
      calls++
      return { allowed: grant ? [{ id: 'a' }] : [], verified: [row] }
    },
  )
  const req = { profileId: 'p', modelId: 'a' }
  expect(await dir.listModels(req)).toEqual([row])
  await dir.listModels(req)
  expect(calls).toBe(1)
  revision = '2'
  await dir.listModels(req)
  expect(calls).toBe(2)
  grant = false
  await expect(dir.resolveModel(req)).rejects.toThrow('MODEL_UNAVAILABLE')
  expect(await dir.listModels(req)).toEqual([])
  const inFlight = dir.listModels({ ...req, refresh: true })
  revision = '3'
  await expect(inFlight).rejects.toThrow('STALE_PROFILE')
})

it('coalesces concurrent loads, isolates clones and expires after five minutes', async () => {
  let calls = 0,
    now = 0
  const row = {
    modelId: 'a',
    displayName: 'A',
    protocol: 'gemini',
    capabilities: ['text', 'stream'],
    engines: ['general'],
  }
  const dir = createDirectory(
    () => '1',
    async () => {
      calls++
      return { allowed: [{ id: 'a' }], verified: [row] }
    },
    () => now,
  )
  const req = { profileId: 'p' }
  const [a, b] = await Promise.all([dir.listModels(req), dir.listModels(req)])
  a[0].displayName = 'mutated'
  expect(b[0]).toEqual(row)
  expect(calls).toBe(1)
  now = 300000
  expect(await dir.listModels(req)).toEqual([row])
  expect(calls).toBe(2)
  const pending = dir.listModels({ ...req, refresh: true })
  dir.clear('p')
  await expect(pending).rejects.toThrow('STALE_PROFILE')
})
