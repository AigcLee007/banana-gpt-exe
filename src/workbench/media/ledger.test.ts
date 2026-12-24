import { createRequire } from 'node:module'
import { expect, it } from 'vitest'

const load = createRequire(import.meta.url)
const { recover } = load('../../../electron/workbench/media/ledger.cjs')

it('never resubmits uncertain or accepted media jobs', () => {
  for (const status of ['submitting', 'unknown', 'polling']) {
    expect(recover(status, null)).toBe('reconcile')
    expect(recover(status, '  ')).toBe('reconcile')
    expect(recover(status, 'remote-a')).toBe('poll')
  }
  expect(recover('saving', 'remote-a')).toBe('save')
  expect(recover('saving', null)).toBe('save')
  expect(recover('needs_auth', 'remote-a')).toBe('reauthorize')
  for (const status of ['done', 'failed', 'canceled']) expect(recover(status, 'remote-a')).toBe('stop')
  for (const status of ['approval', 'reserved', 'invalid']) expect(recover(status, null)).toBe('review')
})
