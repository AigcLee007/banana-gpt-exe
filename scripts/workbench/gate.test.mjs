import { test } from 'node:test'
import assert from 'node:assert/strict'
import { missing, keys } from './gate.mjs'

const rows = () => Object.fromEntries(keys.map(key => [key, { pass: true, ref: key, build: 'a1' }]))
test('requires distinct evidence categories for both Macs, real billing and every other candidate check', () => {
  assert.equal(new Set(keys).size, 20)
  const report = rows()
  assert.deepEqual(missing(report, 'a1'), [])
  report.billing.pass = false
  report.macIntel.build = 'previous'
  report.macArm.ref = '  '
  assert.deepEqual(missing(report, 'a1').sort(), ['billing', 'macArm', 'macIntel'])
})
test('every row is mandatory and must belong to this build', () => {
  for (const key of keys) {
    for (const bad of [null, {}, { pass: 'true', ref: key, build: 'a1' }, { pass: true, ref: key, build: 'a2' }])
      assert.deepEqual(missing({ ...rows(), [key]: bad }, 'a1'), [key])
  }
  assert.deepEqual(missing(Object.create(rows()), 'a1'), keys)
  assert.deepEqual(missing({}, 'a1'), keys)
  assert.deepEqual(missing(rows(), ''), keys)
})
