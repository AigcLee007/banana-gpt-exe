import { createRequire } from 'node:module'
import { expect, it, vi } from 'vitest'
const { createTaskTools } = createRequire(import.meta.url)('../../../electron/workbench/taskTools.cjs')
const setup = (access = false) => {
  const record = vi.fn()
  const documents = vi.fn(({ kind, ref }: { kind: string; ref: string }) => {
    if (kind === 'list') return [{ ref: 'doc', name: '说明.md', length: 9, source: 'other-task' }]
    if (ref !== 'doc') throw Error('private path')
    return { text: '调色板为蓝色 T7', name: '说明.md' }
  })
  const controller = new AbortController()
  const turns = [{ prompt: '之前', answer: '报价 42', status: 'done' },
    { prompt: '报价', answer: 'private', status: 'error' }, { prompt: '当前报价', status: 'running' }]
  const { tools, execute } = createTaskTools({ record, turns, documents: access ? documents : undefined })
  const run = (name: string, args: object) => execute({ id: 'id', name, args }, controller.signal)
  return { run, record, tools, documents, controller }
}

it('supports a plan, arithmetic, validation, and exact retrieval from this task', async () => {
  const { run, record, documents, tools } = setup()
  expect(JSON.stringify(tools)).not.toContain('list_documents')
  await expect(run('read_document', { ref: 'doc', offset: 0 })).rejects.toThrow()
  expect(documents).not.toHaveBeenCalled()
  const steps = [{ step: '核算', status: 'in_progress' }, { step: '复查', status: 'pending' }]
  expect(await run('update_plan', { steps })).toMatchObject({ saved: true })
  expect(record.mock.calls[0][0].plan).toEqual(steps)
  expect(await run('calculate', { operation: 'multiply', values: [6, 7] })).toEqual({ result: 42 })
  expect(await run('calculate', { operation: 'divide', values: [7, 0] })).toHaveProperty('error')
  expect(await run('inspect_text', { text: '茶🌱\n12' })).toMatchObject({ characters: 5, lines: 2 })
  const result = await run('search_history', { query: '报价' })
  expect(result.matches).toHaveLength(1)
  expect(result.matches[0].excerpt).toContain('42')
  expect(JSON.stringify(result)).not.toContain('private')
  await expect(run('calculate', { operation: 'multiply', values: [2, 3], code: 'invalid' })).rejects.toThrow()
})

it('exposes only whitelisted bounded text reads during a specific grant and records summaries without document contents', async () => {
  const { run, record, documents, controller } = setup(true)
  const list = await run('list_documents', {})
  expect(list.documents).toEqual([{ ref: 'doc', name: '说明.md', length: 9 }])
  const result = await run('search_documents', { query: '蓝色' })
  expect(result.matches[0].excerpt).toContain('T7')
  expect(await run('read_document', { ref: 'doc', offset: 2 })).toMatchObject({ text: '板为蓝色 T7' })
  expect(JSON.stringify(record.mock.calls)).not.toContain('T7')
  expect(await run('read_document', { ref: 'missing', offset: 0 })).toHaveProperty('error')
  await expect(run('read_document', { ref: '../outside', offset: 0 })).rejects.toThrow()
  const count = documents.mock.calls.length
  controller.abort()
  await expect(run('list_documents', {})).rejects.toThrow()
  expect(documents.mock.calls).toHaveLength(count)
})
