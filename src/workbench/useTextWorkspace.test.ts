// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { hasDesktopWork } from '../lib/desktopWorkActivity'
import { restoreWorkspace, textInput, useTextWorkspace } from './useTextWorkspace'
import type { TaskProgress, WorkbenchBridge, WorkspaceData } from './runtime/contracts'

vi.mock('../store', () => ({ useStore: { getState: () => ({ settings: { profiles: [] } }) } }))

it('restores partial text once but never sends interrupted or stopped turns', () => {
  const saved = restoreWorkspace(null)
  saved.tasks[0].turns = [
    { prompt: 'first', answer: 'yes', status: 'done', error: '' },
    { prompt: 'stop', answer: 'ignore', status: 'error', error: '已停止生成。' },
    { prompt: 'lost', answer: 'partial', status: 'running', error: '' },
  ]
  const result = restoreWorkspace(saved)
  expect(restoreWorkspace(result)).toEqual(result)
  expect(result.tasks[0].turns[2]).toMatchObject({ status: 'error', answer: 'partial', error: '上次请求已中断' })
  expect(textInput(result.tasks[0], 'new')).toEqual([
    { role: 'user', content: 'first' }, { role: 'assistant', content: 'yes' }, { role: 'user', content: 'new' },
  ])
})

let state: ReturnType<typeof useTextWorkspace>
function Probe() { state = useTextWorkspace(0, '', () => {}); return null }
const choice = { accountId: 'session', protocol: 'responses' as const, model: 'gpt-6-astra' as const, label: 'Astra', mask: '****' }
async function mount(data: WorkspaceData | null = null, progress: TaskProgress | null = null) {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const saveWorkspace = vi.fn().mockResolvedValue(undefined)
  const saveDraft = vi.fn().mockResolvedValue(undefined)
  const saveReply = vi.fn().mockResolvedValue(undefined)
  const chooseProject = vi.fn().mockResolvedValue({ label: '茶社' })
  const releaseProject = vi.fn().mockResolvedValue(undefined)
  const leaveWorkspace = vi.fn().mockResolvedValue(undefined)
  const submitAgentText = vi.fn()
  const taskProgress = vi.fn().mockResolvedValue(progress)
  window.workbench = { connectionStatus: async () => ({ persistent: true, mask: '****' }),
    openWorkspace: async () => ({ session: 'local', data }), saveWorkspace, saveDraft, submitTask: submitAgentText, taskProgress,
    chooseProject, releaseProject, leaveWorkspace, saveReply, cancelAgentText: async () => {} } as unknown as WorkbenchBridge
  const root = createRoot(document.createElement('div'))
  await act(async () => root.render(createElement(Probe)))
  return { root, saveWorkspace, saveDraft, submitAgentText, taskProgress, chooseProject, releaseProject, leaveWorkspace, saveReply }
}
afterEach(() => { delete window.workbench })

it('binds an explicit edit grant to this selection, never sends it in chat and preserves local review after stop', async () => {
  const { root, chooseProject, submitAgentText, releaseProject, saveWorkspace } = await mount()
  const project = { label: '算术示例', selection: crypto.randomUUID(), writable: true, terminal: true }
  chooseProject.mockResolvedValueOnce(project).mockRejectedValueOnce(Error('PROJECT_UNAVAILABLE'))
  await act(async () => state.changeFolder())
  await act(async () => state.changeFolder())
  expect(state.folder).toMatchObject(project)
  await act(async () => state.draft('运行测试'))
  const code = { selection: project.selection, access: 'edit' as const }
  const engine = { ...choice, engine: 'codex' as const }
  await act(async () => state.send(engine, { code }))
  await act(async () => state.send(engine, { agent: true, code: { ...code, selection: 'stale' } }))
  expect(submitAgentText).not.toHaveBeenCalled()
  expect(state.active?.draft).toBe('运行测试')
  let finish!: () => void
  submitAgentText.mockImplementationOnce(() => new Promise((_, reject) => { finish = () => reject(Error('AGENT_CANCELLED')) }))
  let result!: Promise<void>
  await act(async () => { result = state.send(engine, { agent: true, code }) })
  expect(submitAgentText.mock.calls[0][0].code).toEqual(code)
  expect(JSON.stringify(saveWorkspace.mock.calls)).not.toContain(project.selection)
  await act(async () => { state.stop(); finish(); await result })
  expect(releaseProject).not.toHaveBeenCalled()
  expect(state.folder.selection).toBe(project.selection)
  await act(async () => state.create('local'))
  expect(state.folder.selection).toBeUndefined()
  act(() => root.unmount())
})
const checkpoint: TaskProgress = { id: 'resume', turn: 1, model: 'old', mode: 'general', documents: true,
  protocol: 'messages', status: 'paused', requests: 2, inputTokens: 10, outputTokens: 2, compressed: 0, plan: [], activity: [] }
function interrupted() {
  const saved = restoreWorkspace(null, '未发送的草稿')
  saved.tasks[0].turns.push({ prompt: '原来的任务', answer: '片段', status: 'running', error: '' })
  return saved
}
it('loads progress without paying and resumes the same turn on another model without inheriting document access', async () => {
  const data = interrupted()
  const { root, submitAgentText, saveWorkspace } = await mount(data, checkpoint)
  expect(state.progress).toEqual(checkpoint)
  expect(submitAgentText).not.toHaveBeenCalled()
  submitAgentText.mockImplementation(async (_, _delta, publish) => {
    publish({ ...checkpoint, model: choice.model, status: 'done' })
    return { text: '完整结果' }
  })
  await act(async () => state.send({ ...choice, engine: 'codex' }, { agent: true, resume: checkpoint.id }))
  expect(submitAgentText.mock.calls[0][0]).toEqual({ accountId: choice.accountId, session: 'local',
    project: 'local', task: data.active, turn: 1, localId: expect.any(String), mode: 'codex',
    model: choice.model, documents: false, resume: checkpoint.id })
  expect(saveWorkspace.mock.calls.at(-2)![1].tasks[0].turns[0]).toMatchObject({ answer: '片段', status: 'running' })
  expect(state.active).toMatchObject({ draft: '未发送的草稿',
    turns: [{ prompt: '原来的任务', answer: '完整结果', status: 'done', error: '' }] })
  expect(state.progress?.status).toBe('done')
  act(() => root.unmount())
})
it('rejects a stale resume or unsupported tools and rolls back failed recovery saves', async () => {
  const { root, saveWorkspace, submitAgentText } = await mount(interrupted(), checkpoint)
  const task = state.active
  await act(async () => state.send(choice, { resume: 'wrong' }))
  await act(async () => state.send(choice, { agent: true }))
  saveWorkspace.mockRejectedValueOnce(Error('disk'))
  await act(async () => state.send(choice, { resume: checkpoint.id }))
  expect(submitAgentText).not.toHaveBeenCalled()
  expect(state.active).toEqual(task)
  expect(state.progress).toEqual(checkpoint)
  act(() => root.unmount())
})
it('requests a fresh selection after denial and does not let a Codex-only model send a plain turn', async () => {
  const { root, submitAgentText } = await mount()
  const onUnavailable = vi.fn()
  await act(async () => state.draft('请核对'))
  await act(async () => state.send({ ...choice, agentOnly: true, engine: 'codex' }))
  expect(submitAgentText).not.toHaveBeenCalled()
  expect(state.active?.draft).toBe('请核对')
  submitAgentText.mockRejectedValueOnce(Error('FORBIDDEN'))
  await act(async () => state.send(choice, { onUnavailable }))
  expect(onUnavailable).toHaveBeenCalledOnce()
  expect(state.active!.turns[0].error).toContain('模型权限')
  act(() => root.unmount())
})
it('uses main-process history after 51 rounds and never accepts late events from a previous task', async () => {
  const data = restoreWorkspace(null, '下一轮')
  data.tasks[0].turns = Array.from({ length: 51 }, () => ({ prompt: '问', answer: '答', status: 'done', error: '' }))
  const { root, submitAgentText, taskProgress } = await mount(data)
  let finish!: (value: { text: string }) => void
  submitAgentText.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  let pending!: Promise<void>
  await act(async () => { pending = state.send({ ...choice, engine: 'general' }, { agent: true, documents: true }) })
  const [job, , publish] = submitAgentText.mock.calls[0]
  expect(job).toMatchObject({ turn: 52, mode: 'general', documents: true, resume: null })
  expect(job).not.toHaveProperty('input')
  await act(async () => publish({ ...checkpoint, turn: 52, compressed: 10, status: 'running' }))
  expect(state.progress?.compressed).toBe(10)
  await act(async () => state.create('local'))
  await act(async () => { publish(checkpoint); finish({ text: '结束' }); await pending })
  expect(state.progress).toBeFalsy()
  let late!: (value: TaskProgress) => void
  taskProgress.mockReturnValueOnce(new Promise(resolve => { late = resolve }))
  await act(async () => state.select(data.active))
  await act(async () => state.create('local'))
  await act(async () => late(checkpoint))
  expect(state.progress).toBeFalsy()
  act(() => root.unmount())
})
it('shows a safe usage error and fetches a paused checkpoint when the final event is lost', async () => {
  const { root, taskProgress, submitAgentText } = await mount()
  await act(async () => state.draft('费用'))
  taskProgress.mockResolvedValue(checkpoint)
  submitAgentText.mockRejectedValueOnce(Error('secret: TOOL_USAGE_UNKNOWN'))
  await act(async () => state.send(choice))
  expect(state.active?.turns[0].error).toContain('用量')
  expect(state.active?.turns[0].error).not.toContain('secret')
  expect(state.progress).toEqual(checkpoint)
  act(() => root.unmount())
})

it('retains an oversized UTF-8 excerpt without submitting or creating a failed turn', async () => {
  const { root, submitAgentText } = await mount()
  const excerpt = '茶'.repeat(175000)
  await act(async () => state.draft(excerpt))
  await act(async () => state.send(choice))
  expect(state.warning).toContain('512 KB')
  expect(state.active).toMatchObject({ draft: excerpt, turns: [] })
  expect(submitAgentText).not.toHaveBeenCalled()
  act(() => root.unmount())
})

it('drops late previews, keeps names out of saves and clears the list on failure', async () => {
  const { root, saveWorkspace, chooseProject } = await mount()
  const result = { entries: [{ name: 'private.txt', kind: 'file' as const }], truncated: false }
  const preview = vi.fn().mockResolvedValue(result)
  window.workbench!.previewProject = preview
  await act(async () => state.changeFolder())
  await act(async () => state.previewFolder())
  expect(state.folder.preview).toEqual(result)
  chooseProject.mockResolvedValueOnce(null)
  await act(async () => state.changeFolder())
  expect(state.folder.preview).toEqual(result)
  await act(async () => state.changeFolder())
  expect(state.folder.preview).toBeUndefined()
  preview.mockRejectedValueOnce(Error('PROJECT_UNAVAILABLE'))
  await act(async () => state.previewFolder())
  expect(state.folder.label).toBe('')
  expect(state.folder.error).toContain('重新选择')
  await act(async () => state.changeFolder())
  let resolve!: (value: typeof result) => void
  preview.mockReturnValueOnce(new Promise(done => { resolve = done }))
  await act(async () => { void state.previewFolder() })
  await act(async () => state.create('local'))
  await act(async () => resolve(result))
  expect(state.folder.preview).toBeUndefined()
  expect(JSON.stringify(saveWorkspace.mock.calls)).not.toContain('private.txt')
  act(() => root.unmount())
})

it.each(['🌱春茶', '改写'])('saves skipped frames from the acknowledged offset or replaces revised text: %s', async text => {
  const { root, saveWorkspace, submitAgentText, saveReply } = await mount()
  vi.useFakeTimers()
  try {
    let finish!: (value: { text: string }) => void
    submitAgentText.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    await act(async () => state.draft('测试'))
    let pending!: Promise<void>
    await act(async () => { pending = state.send(choice) })
    const delta = submitAgentText.mock.calls[0][1]
    for (const part of ['🌱', '春']) {
      await act(async () => { delta(part); await vi.advanceTimersByTimeAsync(50) })
    }
    expect(state.active!.turns[0].answer).toBe('🌱春')
    expect(saveReply).toHaveBeenCalledTimes(1)
    expect(saveReply.mock.calls[0][2]).toMatchObject({ offset: 0, delta: '🌱', status: 'running' })
    await act(async () => { finish({ text }); await pending })
    if (text === '改写') {
      expect(saveReply).toHaveBeenCalledTimes(1)
      expect(saveWorkspace.mock.calls.at(-1)![1].tasks[0].turns[0]).toMatchObject({ answer: text, status: 'done' })
    } else {
      expect(saveReply.mock.calls[1][2]).toMatchObject({ offset: 2, delta: '春茶', status: 'done' })
      expect(saveWorkspace).toHaveBeenCalledTimes(2)
    }
  } finally {
    vi.useRealTimers()
    act(() => root.unmount())
  }
})

it('keeps the folder on stop, unbinds only on request and ignores late picker results', async () => {
  const { root, chooseProject, releaseProject, leaveWorkspace, saveWorkspace } = await mount()
  await act(async () => state.changeFolder())
  expect(state.folder.label).toBe('茶社')
  await act(async () => state.stop())
  expect(releaseProject).not.toHaveBeenCalled()
  expect(state.folder.label).toBe('茶社')
  expect(state.folders.get('local')).toBe('茶社')
  await act(async () => state.changeFolder(true))
  expect(releaseProject).toHaveBeenCalledWith('local', state.active!.id)
  expect(state.folder.label).toBe('')
  expect(state.folders.has('local')).toBe(false)
  let resolve!: (value: { label: string }) => void
  chooseProject.mockReturnValueOnce(new Promise(done => { resolve = done }))
  await act(async () => { void state.changeFolder() })
  await act(async () => state.create('local'))
  await act(async () => resolve({ label: '茶社' }))
  expect(state.folder.label).toBe('')
  expect(JSON.stringify(saveWorkspace.mock.calls)).not.toContain('茶社')
  act(() => root.unmount())
  expect(leaveWorkspace).toHaveBeenCalledWith('local')
})

it('waits for an acknowledged task switch, drops late restores and refreshes read access only on selection changes', async () => {
  const { root, saveWorkspace, submitAgentText } = await mount()
  const first = state.active!.id
  const project = { label: '工作台', selection: 'current', writable: true, terminal: true }
  let saved!: () => void, activated!: (value: typeof project) => void
  const restore = vi.fn().mockReturnValueOnce(new Promise(resolve => { activated = resolve })).mockResolvedValue(project)
  window.workbench!.restoreProject = restore
  saveWorkspace.mockReturnValueOnce(new Promise(resolve => { saved = () => resolve(undefined) }))
  await act(async () => state.create('second', '第二个'))
  expect(state.folder.busy).toBe(true)
  expect(restore).not.toHaveBeenCalled()
  await act(async () => saved())
  expect(restore).toHaveBeenCalledWith('local', state.active!.id)
  await act(async () => state.draft('读取项目'))
  await act(async () => state.send(choice))
  expect(submitAgentText).not.toHaveBeenCalled()
  await act(async () => state.select(first))
  await act(async () => activated({ ...project, label: '旧项目', selection: 'old' }))
  expect(state.folder).toMatchObject({ ...project, busy: false })
  expect([...state.folders]).toEqual([['local', project.label]])
  await act(async () => state.draft('介绍一下项目'))
  submitAgentText.mockResolvedValue({ text: '已读取' })
  const code = { selection: 'current', access: 'read' as const }
  await act(async () => state.send(choice, { code }))
  expect(submitAgentText.mock.calls[0][0]).toMatchObject({ code, mode: 'chat', documents: false, task: first })
  expect(restore).toHaveBeenCalledTimes(2)
  const toggle = window.workbench!.setProjectReading = vi.fn()
    .mockResolvedValueOnce({ ...project, selection: 'new', paused: true })
    .mockResolvedValueOnce({ ...project, selection: 'again' })
  await act(async () => state.setProjectReading(false))
  expect(toggle).toHaveBeenCalledWith('local', first, { enabled: false, selection: 'current' })
  await act(async () => state.draft('再看一次'))
  await act(async () => state.send(choice, { code: { ...code, selection: 'new' } }))
  await act(async () => state.setProjectReading(true))
  expect(state.folder.paused).toBe(false)
  await act(async () => state.send(choice, { code }))
  expect(submitAgentText).toHaveBeenCalledTimes(1)
  expect(state.active!.draft).toBe('再看一次')
  act(() => root.unmount())
})

it('opens a folder once, preserves a custom name, and returns to the latest unarchived conversation', async () => {
  const { root, chooseProject, submitAgentText } = await mount()
  const picked = { id: 'folder-id', label: '茶社' }
  const selection = { label: '茶社', selection: 'one', writable: false, terminal: false }
  window.workbench!.openFolderProject = vi.fn().mockResolvedValueOnce(null).mockResolvedValue(picked)
  window.workbench!.restoreProject = vi.fn().mockResolvedValue(selection)
  await act(async () => state.rename('project', 'local', '茶社'))
  await act(async () => { expect(await state.openFolderProject()).toBe(false) })
  expect(state.active!.project).toBe('local')
  await act(async () => { expect(await state.openFolderProject()).toBe(true) })
  expect(state.snapshot!.projects[1].name).toBe('茶社 (2)')
  expect(state.folder).toMatchObject(selection)
  await act(async () => state.rename('project', picked.id, '手动命名'))
  await act(async () => state.create(picked.id))
  const recent = state.active!.id
  await act(async () => state.draft('保留草稿'))
  await act(async () => state.projectAction(picked.id, 'archive'))
  expect(state.active!.project).toBe('local')
  await act(async () => { await state.openFolderProject() })
  expect(state.snapshot!.projects).toHaveLength(2)
  expect(state.snapshot!.projects[1]).toMatchObject({ name: '手动命名', archived: false })
  expect(state.active).toMatchObject({ id: recent, draft: '保留草稿' })
  expect(chooseProject).not.toHaveBeenCalled()
  expect(submitAgentText).not.toHaveBeenCalled()
  act(() => root.unmount())
})

it('sends only the sanitized draft and retries unsaved metadata with a full save', async () => {
  const { root, saveWorkspace, saveDraft } = await mount()
  const id = state.active!.id
  await act(async () => state.draft('hello'))
  await act(async () => state.draft('api_key=test'))
  expect(saveDraft.mock.calls).toEqual([['local', id, 'hello'], ['local', id, '']])
  expect(saveWorkspace).toHaveBeenCalledTimes(1)
  saveWorkspace.mockRejectedValueOnce(Error('full'))
  await act(async () => state.rename('task', id, '标题'))
  expect(state.warning).toContain('未保存')
  await act(async () => state.draft('retry'))
  expect(saveWorkspace.mock.calls.at(-1)![1].tasks[0]).toMatchObject({ title: '标题', draft: 'retry' })
  expect(state.warning).toBe('')
  act(() => root.unmount())
})

it('does not send if the pre-submit snapshot cannot be saved', async () => {
  const { root, saveWorkspace, submitAgentText } = await mount()
  await act(async () => state.draft('保留输入'))
  saveWorkspace.mockRejectedValueOnce(Error('storage'))
  await act(async () => state.send(choice))
  expect(state.warning).toContain('未保存')
  expect(state.active).toMatchObject({ draft: '保留输入', turns: [] })
  expect(submitAgentText).not.toHaveBeenCalled()
  expect(hasDesktopWork()).toBe(false)
  act(() => root.unmount())
})

it('keeps the updater busy during a background turn and only updates its original task', async () => {
  const { root, submitAgentText, saveReply } = await mount()
  let finish!: (value: { text: string }) => void
  submitAgentText.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  const id = state.active!.id
  await act(async () => state.draft('第一项'))
  let pending!: Promise<void>
  await act(async () => { pending = state.send(choice) })
  await act(async () => state.archive(id, true))
  expect(state.active!.id).toBe(id)
  await act(async () => state.create('p2', '第二个项目'))
  await act(async () => state.projectAction('local', 'archive'))
  expect(state.snapshot!.projects[0].archived).toBeFalsy()
  await act(async () => state.draft('第二项'))
  expect(hasDesktopWork()).toBe(true)
  await act(async () => { finish({ text: '第一项答复' }); await pending })
  expect(saveReply).toHaveBeenCalledWith('local', id, { count: 1, offset: 0, delta: '第一项答复', status: 'done', error: '' })
  expect(hasDesktopWork()).toBe(false)
  expect(state.active).toMatchObject({ draft: '第二项', turns: [] })
  await act(async () => state.select(id))
  expect(state.active!.turns[0]).toMatchObject({ answer: '第一项答复', status: 'done' })
  act(() => root.unmount())
})

it('warns across tasks until the final reply or a recovery snapshot is saved', async () => {
  const { root, submitAgentText, saveReply } = await mount()
  let finish!: (value: { text: string }) => void, reject!: () => void
  submitAgentText.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  saveReply.mockReturnValueOnce(new Promise((_, fail) => { reject = fail }))
  expect(state.waitBeforeDowngrade).toBe(false)
  await act(async () => state.draft('测试'))
  await act(async () => { void state.send(choice) })
  await act(async () => state.create('local'))
  expect(state.waitBeforeDowngrade).toBe(true)
  await act(async () => finish({ text: '完成' }))
  expect(state.waitBeforeDowngrade).toBe(true)
  await act(async () => reject())
  expect(state.warning).toContain('未保存')
  expect(state.waitBeforeDowngrade).toBe(true)
  await act(async () => state.draft('恢复保存'))
  expect(state.waitBeforeDowngrade).toBe(false)
  act(() => root.unmount())
})

it('keeps same-name tasks independent, restores drafts and always has a visible selection', async () => {
  const { root, submitAgentText } = await mount()
  const a = state.active!.id
  await act(async () => state.rename('project', 'local', '  官网  '))
  await act(async () => state.rename('task', a, '首页'))
  await act(async () => state.draft('第一版'))
  await act(async () => state.create('p2', '商城'))
  const b = state.active!.id
  await act(async () => state.rename('project', 'p2', '官网'))
  await act(async () => state.rename('task', b, '首页'))
  expect(state.snapshot!.projects.map(p => p.name)).toEqual(['官网', '商城'])
  await act(async () => state.select(a))
  expect(state.active!.opened!).toBeGreaterThan(state.snapshot!.tasks.find(t => t.id === b)!.opened!)
  await act(async () => state.archive(a, true))
  expect(state.active!.project).toBe('local')
  expect(state.active!.id).not.toBe(a)
  await act(async () => state.select(a))
  expect(state.active!.id).not.toBe(a)
  await act(async () => state.archive(a, false))
  expect(state.active).toMatchObject({ id: a, title: '首页', draft: '第一版' })
  expect(submitAgentText).not.toHaveBeenCalled()
  act(() => root.unmount())
})

it('pins and archives a whole project without changing individual archive flags or drafts', async () => {
  const { root, submitAgentText } = await mount()
  const first = state.active!.id
  await act(async () => state.projectAction('local', 'archive'))
  expect(state.snapshot!.projects[0].archived).toBeFalsy()
  await act(async () => state.create('tea', '茶社'))
  await act(async () => state.projectAction('tea', 'pin'))
  const archived = state.active!.id
  await act(async () => state.archive(archived, true))
  await act(async () => state.draft('保留输入'))
  const last = state.active!.id
  await act(async () => state.projectAction('tea', 'archive'))
  expect(state.active!.id).toBe(first)
  await act(async () => { state.select(last); state.create('tea'); state.archive(archived, false) })
  expect(state.active!.id).toBe(first)
  await act(async () => state.projectAction('tea', 'restore'))
  expect(state.active).toMatchObject({ id: last, draft: '保留输入' })
  expect(state.snapshot!.tasks.find(t => t.id === archived)!.archived).toBe(true)
  expect(state.snapshot!.projects[1].pinned).toBe(true)
  await act(async () => state.projectAction('tea', 'pin'))
  expect(state.snapshot!.projects[1].pinned).toBe(false)
  expect(submitAgentText).not.toHaveBeenCalled()
  act(() => root.unmount())
})

it('keeps the model selected after a failed gateway quota hold', async () => {
  const { root, submitAgentText } = await mount()
  const onUnavailable = vi.fn()
  await act(async () => state.draft('请核对'))
  submitAgentText.mockRejectedValueOnce(Error('QUOTA_HOLD_FAILED'))
  await act(async () => state.send(choice, { onUnavailable }))
  expect(onUnavailable).not.toHaveBeenCalled()
  expect(state.active!.turns[0].error).toContain('网关未能预扣额度')
  act(() => root.unmount())
})
