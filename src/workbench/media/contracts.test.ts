import { expect, it } from 'vitest'
import { canPublish, type MediaProjection } from './contracts'

const task: MediaProjection = {
  toolCallId: 'c', mediaTaskId: 'm', status: 'done', assetIds: ['a'],
}

it('requires at least one saved asset to publish a completed task', () => {
  expect(canPublish({ ...task, assetIds: [] })).toBe(false)
  expect(canPublish(task)).toBe(true)
})

it.each([
  'approval', 'reserved', 'submitting', 'unknown', 'polling', 'saving', 'failed', 'canceled', 'needs_auth',
] as const)('withholds assets while status is %s', status => {
  expect(canPublish({ ...task, status })).toBe(false)
})
