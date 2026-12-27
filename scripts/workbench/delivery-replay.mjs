// Offline, deterministic comparison of the variable part of five requests.
// No provider framing, tool schemas or billing estimates are included.
import assert from 'node:assert/strict'
import { continuity } from '../../electron/workbench/continuity.cjs'

const prompt = '写 README.md'
const state = { code: 'edit', plan: [
  { step: 'code', status: 'completed' }, { step: 'documentation', status: 'in_progress' },
], activity: [] }
const flow = continuity(state, undefined, prompt)
const input = [{ content: prompt }], history = []
const sizes = []
for (let i = 0; i < 12; i++) {
  flow.record({ name: 'edit_file', args: {} }, { applied: true, path: 'src/modules/inventory/item-' + i + '.js' })
}
function turn(name, args, result, measure = true) {
  flow.record({ name, args }, result)
  if (name === 'project_command' || name === 'update_plan') result.delivery = flow.deliveryReceipt()
  history.push({ name, args }, { result })
  const prepared = flow.prepare(input, history)
  const bytes = Buffer.byteLength(JSON.stringify({ instructions: flow.instructions(''), prompt: prepared, history }))
  if (measure) sizes.push(bytes)
}
turn('project_command', { action: 'run', program: 'npm', args: ['test'] }, { exitCode: 0, stdout: 'ok '.repeat(300) }, false)
turn('project_command', { action: 'run', program: 'npm', args: ['run', 'build'] }, { exitCode: 0, stdout: 'built '.repeat(100) })
turn('update_plan', { steps: state.plan }, { saved: true })
turn('read_file', { path: 'README.md', offset: 0 }, { error: 'missing', missing: true })
turn('edit_file', { path: 'README.md', replace: 'Help text '.repeat(100) }, { applied: true, path: 'README.md' })
state.plan = state.plan.map(p => ({ ...p, status: 'completed' }))
turn('update_plan', { steps: state.plan, review: 'docs_only' }, { saved: true })
assert.equal(flow.ready(), true)
console.log({ sizes, totalBytes: sizes.reduce((sum, n) => sum + n, 0) })
