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

it('pages through a completed turn exactly without exposing drafts, failed text or clipped surrogate pairs', async () => {
  const record = vi.fn()
  const answer = '茶'.repeat(3999) + '🌱明细 42'
  const turns = [{ prompt: '简报', status: 'done', answer },
    { prompt: '失败', status: 'error', answer: '未完成' },
    { prompt: '新问题', status: 'running', answer: '' }]
  const { execute } = createTaskTools({ turns, record })
  const read = (turn: number, offset = 0, role = 'answer') => execute({
    name: 'read_history', args: { turn, offset, role },
  }, new AbortController().signal)
  const first = await read(1)
  expect(first.next).toBe(3999)
  const second = await read(1, first.next)
  expect(first.text + second.text).toBe(answer)
  expect(second.next).toBeNull()
  expect(await read(1, 0, 'prompt')).toMatchObject({ text: '简报' })
  expect(await read(1, 4000)).toHaveProperty('error')
  for (const turn of [2, 3, 4]) expect(await read(turn)).toHaveProperty('error')
  await expect(read(1, 0, 'draft')).rejects.toThrow('BAD_TOOL_ARGUMENTS')
  expect(JSON.stringify(record.mock.calls)).not.toMatch(/简报|新问题|明细 42|未完成/)
})

it('keeps search offsets in the original text and always advances past malformed UTF-16', async () => {
  const answer = 'İ'.repeat(200) + '🌱' + 'a'.repeat(99) + 'Tea.[' + 'x'.repeat(200)
  const turns = [{ prompt: '\uDC00开头\uD800', status: 'done', answer }, { status: 'running' }]
  const { execute } = createTaskTools({ turns, record: vi.fn() })
  const run = (name: string, args: object) => execute({ name, args }, new AbortController().signal)
  const result = await run('search_history', { query: 'tea.[' })
  expect(result.matches[0]).toMatchObject({ offset: 200, excerpt: expect.stringContaining('🌱') })
  const match = await run('search_history', { query: '开头' })
  expect(match.matches[0].offset).toBe(0)
  const last = await run('read_history', { turn: 1, role: 'prompt', offset: 3 })
  expect(last).toMatchObject({ next: null, text: '�' })
})

it('omits unreachable history only for native edits without a completed turn', () => {
  const { nativePolicy } = createRequire(import.meta.url)('../../../electron/workbench/taskTools.cjs')
  for (const status of ['done', 'error']) {
    const turns = [{ status }, { status: 'running' }]
    for (const nativeEdit of [true, false]) {
      const { tools } = createTaskTools({ turns, nativeEdit })
      const history = tools.filter((t: { name: string }) => t.name.endsWith('_history'))
      expect(history).toHaveLength(nativeEdit && status !== 'done' ? 0 : 2)
    }
    expect(nativePolicy(turns, true).includes('read_history')).toBe(status === 'done')
    expect(nativePolicy(turns, false)).not.toContain('本机终端已授权')
  }
})
