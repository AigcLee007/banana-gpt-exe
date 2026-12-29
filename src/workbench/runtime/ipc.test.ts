import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { EventEmitter } from 'node:events'
import { expect, it, vi } from 'vitest'
import type { WorkbenchBridge } from './contracts'

const requireModule = createRequire(import.meta.url)
const { trusted, register } = requireModule('../../../electron/workbench/ipc.cjs')
const { createRuntime } = requireModule('../../../electron/workbench/runtime.cjs')
const request = {
  profileId: 'local',
  projectId: 'virtual',
  threadId: 'diagnostics',
  modelId: 'local-check',
  mode: 'chat',
  permission: 'readOnly',
  input: '',
  runId: crypto.randomUUID(),
}
it.each(['stop', 'cancel', 'complete', 'error'])('ends the main-only run lifetime on %s', reason => {
  vi.useFakeTimers()
  try {
    const journal = {
      start: () => ({ kind: 'run.started' }),
      replay: () => Array.from({ length: journal.append.mock.calls.length + 1 },
        (_, i) => ({ seq: i + 1, runId: request.runId })),
      append: vi.fn((_id: string, kind: string) => {
        if (reason === 'error') throw new Error('disk full')
        return { kind }
      }),
    }
    const runtime = createRuntime(journal, vi.fn())
    runtime.start(request)
    const signal = runtime.runSignal(request.runId)
    expect(runtime.runSignal('other')).toBeNull()
    runtime.stop('other')
    expect(signal.aborted).toBe(false)
    if (reason === 'stop') runtime.stop(request.runId)
    else if (reason === 'cancel') runtime.cancelActive()
    else if (reason === 'error') expect(() => runtime.cancelActive()).toThrow('disk full')
    else vi.runAllTimers()
    expect(signal.aborted).toBe(true)
    expect(runtime.runSignal(request.runId)).toBeNull()
    expect(runtime.active()).toBe(false)
    if (reason === 'error') expect(() => runtime.start(request)).toThrow()
  } finally {
    vi.useRealTimers()
  }
})

it.each([true, false])(
  'handles terminal commit failure without broadcasting phantom success, transient=%s',
  (transient) => {
    vi.useFakeTimers()
    try {
      const kinds: string[] = []
      const journal = {
        start: () => ({ kind: 'run.started' }),
        replay: () => kinds.map((_, i) => ({ seq: i + 1, runId: request.runId })),
        append: (_id: string, kind: string) => {
          if (kind === 'run.completed' || (!transient && kind === 'run.failed')) throw new Error('disk full')
          return { kind }
        },
      }
      const runtime = createRuntime(journal, (event: { kind: string }) => kinds.push(event.kind))
      runtime.start(request)
      vi.runAllTimers()
      expect(runtime.active()).toBe(false)
      if (transient) expect(kinds).toEqual(['run.started', 'text.delta', 'run.failed'])
      else {
        expect(kinds).toEqual(['run.started', 'text.delta'])
        expect(() => runtime.start(request)).toThrow()
        expect(() => runtime.replay(request.runId, 0)).toThrow()
      }
    } finally {
      vi.useRealTimers()
    }
  },
)
function setup() {
  const frame = { url: 'app://local/index.html' }
  const main = { mainFrame: frame, isDestroyed: () => false }
  const event = { sender: main, senderFrame: frame }
  const runtime = { start: vi.fn(), replay: vi.fn(), stop: vi.fn(), startExample: vi.fn(), resumeExample: vi.fn() }
  const handlers = new Map()
  register(
    { handle: handlers.set.bind(handlers) },
    () => main,
    () => runtime,
  )
  return {
    frame,
    main,
    event,
    runtime,
    call: (name: string, ...args: unknown[]) => handlers.get('workbench:' + name)(event, ...args),
  }
}
it('accepts only fixed example names and UUIDs from the local main frame', () => {
  const { frame, runtime, call } = setup()
  for (const scenario of ['custom', { name: 'completed' }, null, '']) {
    expect(() => call('startExample', request.runId, scenario)).toThrow()
  }
  expect(() => call('startExample', request.runId, 'completed', {})).toThrow()
  expect(() => call('resumeExample', 'bad')).toThrow()
  call('startExample', request.runId, 'completed')
  call('resumeExample', request.runId)
  frame.url = 'app://local/preview.html'
  expect(() => call('resumeExample', request.runId)).toThrow()
  expect(runtime.startExample).toHaveBeenCalledOnce()
  expect(runtime.resumeExample).toHaveBeenCalledOnce()
})
it('accepts only the current local main frame', () => {
  const { frame, main, event, call } = setup()
  expect(trusted(event, main)).toBe(true)
  expect(trusted({ ...event, senderFrame: { ...frame } }, main)).toBe(false)
  expect(trusted({ ...event, sender: { ...main } }, main)).toBe(false)
  expect(trusted(event, null)).toBe(false)
  for (const url of ['http://127.0.0.1:5173/', 'app://local/preview.html', 'app://local/index.html?mode=agent']) {
    frame.url = url
    expect(() => call('start', request)).toThrow()
  }
})
it('only permits bounded diagnostic requests, rejects unknown fields and arguments', () => {
  const { call, runtime } = setup()
  for (const bad of [
    null,
    {},
    { ...request, path: '/tmp' },
    { ...request, input: 'untrusted' },
    { ...request, modelId: 'other' },
    { ...request, projectId: 'other' },
    { ...request, threadId: '../bad' },
    { ...request, permission: 'default' },
    { ...request, runId: 'a'.repeat(100) },
  ]) {
    expect(() => call('start', bad)).toThrow()
  }
  expect(() => call('start', request, 1)).toThrow()
  expect(() => call('decide', {})).toThrow()
  expect(() => call('stop', '../other')).toThrow()
  for (const after of [-1, NaN, '0', 2 ** 54]) expect(() => call('replay', request.runId, after)).toThrow()
  expect(runtime.start).not.toHaveBeenCalled()
  call('start', request)
  expect(runtime.start).toHaveBeenCalledOnce()
  call('replay', request.runId, 0)
  expect(runtime.replay).toHaveBeenCalledWith(request.runId, 0)
})
it('exposes no general IPC or raw Electron event and unsubscribes precisely', async () => {
  const code = readFileSync(new URL('../../../electron/preload.cjs', import.meta.url), 'utf8')
  const ipcRenderer = Object.assign(new EventEmitter(), { invoke: vi.fn() })
  const globals = new Map<string, WorkbenchBridge>()
  const userActivation = { isActive: false }
  runInNewContext(code, {
    process: { argv: ['--aittco-workbench=app://local'], isMainFrame: true },
    navigator: { userActivation },
    location: new URL('app://local/index.html'),
    require: () => ({ ipcRenderer, contextBridge: { exposeInMainWorld: globals.set.bind(globals) } }),
  })
  const api = globals.get('workbench')!
  expect(Object.keys(api).sort()).toEqual([
    'agentAccount',
    'bindProjectAsset',
    'cancelAgentText',
    'cancelConnect',
    'cancelH3',
    'cancelImage',
    'chooseProject',
    'codeDecision',
    'codePolicy',
    'codeView',
    'connect',
    'connectionStatus',
    'creationDraft',
    'decide',
    'desktopAction',
    'desktopAvailable',
    'disconnect',
    'downloadH3',
    'h3Account',
    'h3Receipt',
    'imageAccount',
    'importProfile',
    'leaveWorkspace',
    'listModels',
    'listProjectAssets',
    'nextImage',
    'officeDocument',
    'onEvent',
    'openFolderProject',
    'openWorkspace',
    'pollH3',
    'previewLocalAsset',
    'previewProject',
    'projectDocuments',
    'projectService',
    'projectSkill',
    'protectH3',
    'queryBalance',
    'reauthorizeH3',
    'refreshModels',
    'releaseProject',
    'removeProjectAsset',
    'replay',
    'restoreProject',
    'resumeExample',
    'resumeH3',
    'runLocalCode',
    'saveDraft',
    'saveReply',
    'saveWorkspace',
    'sealH3',
    'setProjectReading',
    'start',
    'startExample',
    'stop',
    'stopLocalCode',
    'submitAgentText',
    'submitH3',
    'submitImage',
    'submitTask',
    'taskProgress',
    'taskTimeline',
    'textOptions',
    'undoCode',
  ])
  await expect(api.desktopAction!('s', 't', {kind:'start', text:'test', click:false})).rejects.toThrow('Confirm')
  const updates = vi.fn()
  const pause = api.desktopAction!('s', 't', {kind:'pause'}, updates)
  ipcRenderer.emit('workbench:desktopProgress', { private:true }, 's', 'other', {state:'typing', count:1})
  ipcRenderer.emit('workbench:desktopProgress', { private:true }, 's', 't', {state:'paused', count:1})
  await pause
  expect(updates.mock.calls).toEqual([[{state:'paused', count:1}]])
  expect(ipcRenderer.listenerCount('workbench:desktopProgress')).toBe(0)
  const first = vi.fn(),
    second = vi.fn()
  const off = api.onEvent(first)
  api.onEvent(second)
  off()
  ipcRenderer.emit('workbench:event', { secret: true }, { seq: 1 })
  expect(first).not.toHaveBeenCalled()
  expect(second).toHaveBeenCalledWith({ seq: 1 })
  api.stop(request.runId)
  expect(ipcRenderer.invoke).toHaveBeenCalledWith('workbench:stop', request.runId)
  const delta = vi.fn()
  const job = { localId: 'turn', accountId: 'account', model: 'gpt-6-astra', input: [] }
  const pending = api.submitAgentText(job, delta)
  ipcRenderer.emit('workbench:agentDelta', { private: true }, 'other', 'foreign')
  ipcRenderer.emit('workbench:agentDelta', { private: true }, 'turn', 'part')
  await pending
  ipcRenderer.emit('workbench:agentDelta', {}, 'turn', 'late')
  expect(delta.mock.calls).toEqual([['part']])
  ipcRenderer.invoke.mockRejectedValueOnce(Error('failed'))
  await expect(api.submitAgentText(job, delta)).rejects.toThrow('failed')
  expect(ipcRenderer.listenerCount('workbench:agentDelta')).toBe(0)
  const progress = vi.fn()
  const task = { ...job, session: request.runId, task: 't', project: 'p', turn: 1, mode: 'chat' as const, resume: null, documents: false }
  const send = api.submitTask(task, delta, progress)
  ipcRenderer.emit('workbench:taskState', {}, 'turn', { status: 'running' })
  ipcRenderer.emit('workbench:taskState', {}, 'other', { status: 'paused' })
  ipcRenderer.emit('workbench:taskDelta', {}, 'turn', 'task')
  await send
  expect(progress.mock.calls).toEqual([[{ status: 'running' }]])
  expect(delta.mock.calls.at(-1)).toEqual(['task'])
  ipcRenderer.invoke.mockRejectedValueOnce(Error('failed'))
  await expect(api.submitTask(task, delta, progress)).rejects.toThrow()
  expect(ipcRenderer.listenerCount('workbench:taskState')).toBe(0)
  expect(ipcRenderer.listenerCount('workbench:taskDelta')).toBe(0)
  const approval = { runId: request.runId, approvalId: crypto.randomUUID(), decision: 'accept' as const }
  const grant = { policy: 'full' as const, model: 'model', selection: crypto.randomUUID(), accountId: crypto.randomUUID() }
  await expect(api.codePolicy(request.runId, 'task', grant)).rejects.toThrow()
  await expect(api.codeDecision(request.runId, 'task', approval)).rejects.toThrow()
  expect(ipcRenderer.invoke).not.toHaveBeenCalledWith('workbench:codeDecision', request.runId, 'task', approval)
  const command = { localId: crypto.randomUUID(), kind: 'test' as const, selection: crypto.randomUUID(), path: '' }
  const output = vi.fn()
  await expect(api.runLocalCode(request.runId, 'task', command, output)).rejects.toThrow()
  expect(ipcRenderer.invoke).not.toHaveBeenCalledWith('workbench:runLocalCode', request.runId, 'task', command)
  userActivation.isActive = true
  await api.codePolicy(request.runId, 'task', grant)
  expect(ipcRenderer.invoke).toHaveBeenCalledWith('workbench:codePolicy', request.runId, 'task', grant)
  await api.codeDecision(request.runId, 'task', approval)
  expect(ipcRenderer.invoke).toHaveBeenCalledWith('workbench:codeDecision', request.runId, 'task', approval)
  const executed = api.runLocalCode(request.runId, 'task', command, output)
  ipcRenderer.emit('workbench:localCodeState', { private: true }, 'other', { approval: {} })
  ipcRenderer.emit('workbench:localCodeState', { private: true }, command.localId, { approval })
  await executed
  expect(output.mock.calls).toEqual([[{ approval }]])
  expect(ipcRenderer.listenerCount('workbench:localCodeState')).toBe(0)
  expect(ipcRenderer.invoke).toHaveBeenCalledWith('workbench:runLocalCode', request.runId, 'task', command)
})
it('permits local operations from a single frame with a relative target and routes progress only to that frame', async () => {
  const { registerConnection } = requireModule('../../../electron/workbench/ipc.cjs')
  const { event, main, frame } = setup()
  Object.assign(main, { id: 33 })
  const send = vi.fn()
  Object.assign(frame, { send })
  const handlers = new Map()
  const runLocalCode = vi.fn(async (_session, _task, _request, emit) => { emit({ approval: true }); return 'result' })
  const stopLocalCode = vi.fn()
  registerConnection({ handle: handlers.set.bind(handlers) }, () => main, () => ({ runLocalCode, stopLocalCode }))
  const run = handlers.get('workbench:runLocalCode')
  const stop = handlers.get('workbench:stopLocalCode')
  const scope = { localId: crypto.randomUUID(), selection: crypto.randomUUID() }
  const action = { ...scope, kind: 'script', path: 'example.js' }
  for (const extra of [{ program: 'cmd' }, { args: ['--test'] }, { path: '../test.js' }, { path: 'D:/test.js' },
    { path: '.env' }, { kind: 'shell' }, { localId: 'stale' }, { cwd: 'project' }, { kind: 'edit' }])
    await expect(run(event, request.runId, 't', { ...action, ...extra })).rejects.toThrow('WORKBENCH_DENIED')
  await expect(stop(event, request.runId, 't', action)).rejects.toThrow('WORKBENCH_DENIED')
  await expect(run({ ...event, senderFrame: {} }, request.runId, 't', action)).rejects.toThrow('WORKBENCH_DENIED')
  expect(runLocalCode).not.toHaveBeenCalled()
  expect(await run(event, request.runId, 't', action)).toBe('result')
  expect(send.mock.calls).toEqual([['workbench:localCodeState', scope.localId, { approval: true }]])
  await stop(event, request.runId, 't', scope)
  expect(stopLocalCode).toHaveBeenCalledWith(request.runId, 't', scope, expect.objectContaining({ windowId: 33 }))
  main.mainFrame = { ...frame }
  expect(() => runLocalCode.mock.calls[0][3]({ private: true })).toThrow('STALE_PROFILE')
  expect(send).toHaveBeenCalledOnce()
})
it('binds local reads, approval replies and undo to the originating frame without accepting renderer paths or authority', async () => {
  const { registerConnection } = requireModule('../../../electron/workbench/ipc.cjs')
  const { event, main, frame } = setup()
  Object.assign(main, { id: 33 })
  const handlers = new Map()
  const target = { projectService: vi.fn(), codePolicy: vi.fn(), codeDecision: vi.fn(), undoCode: vi.fn(), codeView: vi.fn(), submitTask: vi.fn() }
  registerConnection({ handle: handlers.set.bind(handlers) }, () => main, () => target)
  const selection = crypto.randomUUID(), runId = crypto.randomUUID(), approvalId = crypto.randomUUID()
  const call = (name:string, item:object) => handlers.get('workbench:' + name)(event, request.runId, 'task', item)
  for (const [name, valid, invalid] of [
    ['codeView', { kind: 'read', path: 'src/part.js', offset: 0, selection },
      [{ path: '../file' }, { path: 'C:/root.js' }, { path: '.env' }, { offset: -1 }, { kind: 'write' }]],
    ['codeView', { kind: 'change', id: approvalId, selection }, [{ id: 'old' }, { path: 'file.txt' }]],
    ['projectService', { action: 'input', token: approvalId, line: 'dir' }, [{ line: 'a\nb' }, { line: '' }, { token: 'fake' }]],
    ['projectService', { action: 'status', token: approvalId }, [{ action: 'start' }, { token: 'fake' }, { args: [] }]],
    ['codePolicy', { selection, accountId: runId, model: 'model', policy: 'full' },
      [{ policy: 'always' }, { accountId: 'x' }, { revoke: approvalId }, { selection: null }]],
    ['codeDecision', { runId, approvalId, decision: 'accept' }, [{ decision: true }, { approvalId: 'old' }, { args: [] }]],
    ['undoCode', { selection, runId, ids: [approvalId] }, [{ ids: [approvalId, approvalId] }, { ids: [] }, { path: 'file.js' }]],
  ] as const) {
    const handler = handlers.get('workbench:' + name)
    target[name].mockClear()
    for (const extra of [...invalid, { windowId: 33 }, { root: 'D:/' }])
      await expect(call(name, { ...valid, ...extra })).rejects.toThrow('WORKBENCH_DENIED')
    await expect(handler(event, request.runId, 'task', valid, 'extra')).rejects.toThrow('WORKBENCH_DENIED')
    await expect(handler({ ...event, senderFrame: { ...frame } }, request.runId, 'task', valid)).rejects.toThrow('WORKBENCH_DENIED')
    expect(target[name]).not.toHaveBeenCalled()
    await call(name, valid)
    if (name === 'codeView') expect(target[name]).toHaveBeenCalledWith(request.runId, 'task', valid)
    else expect(target[name]).toHaveBeenCalledWith(request.runId, 'task', valid,
      expect.objectContaining({ windowId: 33, current: expect.any(Function) }))
  }
  const job = { localId: 'turn', session: request.runId, project: 'project', task: 'task', accountId: 'account',
    turn: 1, mode: 'general', model: 'model', documents: false, resume: null, code: { selection, access: 'read' } }
  await handlers.get('workbench:submitTask')(event, job)
  const origin = target.submitTask.mock.calls[0][3]
  expect(origin.windowId).toBe(33)
  expect(origin.current()).toBe(true)
  target.codeView.mockImplementation(async () => { main.mainFrame = { ...frame }; return { text: 'local' } })
  await expect(call('codeView', { selection, kind: 'review' })).rejects.toThrow('STALE_PROFILE')
  expect(origin.current()).toBe(false)
})
it('restricts native task jobs, progress and late events to the originating frame', async () => {
  const { registerConnection } = requireModule('../../../electron/workbench/ipc.cjs')
  const { event, main, frame } = setup()
  const send = vi.fn()
  Object.assign(frame, { send })
  const handlers = new Map()
  const taskProgress = vi.fn()
  const taskTimeline = vi.fn()
  const submitTask = vi.fn((_job: unknown, emit: (text: string) => void, progress: (state: object) => void) => {
    emit('first')
    progress({ status: 'running' })
    main.mainFrame = { url: frame.url }
    progress({ status: 'done' })
  })
  registerConnection({ handle: handlers.set.bind(handlers) }, () => main, () => ({ submitTask, taskProgress, taskTimeline }))
  const job = { localId: 'turn', session: request.runId, project: 'project', task: 'task', accountId: 'account',
    turn: 1, mode: 'general', model: 'model', documents: false, resume: null }
  const submit = handlers.get('workbench:submitTask')
  for (const extra of [{ tools: [] }, { url: 'test' }, { input: [] }, { resume: '../bad' }, { documents: 1 }, { session: 'bad' }])
    await expect(submit(event, { ...job, ...extra })).rejects.toThrow('WORKBENCH_DENIED')
  expect(submitTask).not.toHaveBeenCalled()
  await expect(handlers.get('workbench:taskProgress')(event, request.runId, '../bad')).rejects.toThrow('WORKBENCH_DENIED')
  await handlers.get('workbench:taskProgress')(event, request.runId, 'task')
  expect(taskProgress).toHaveBeenCalledWith(request.runId, 'task')
  await expect(handlers.get('workbench:taskTimeline')(event, request.runId, '../bad')).rejects.toThrow('WORKBENCH_DENIED')
  await handlers.get('workbench:taskTimeline')(event, request.runId, 'task')
  expect(taskTimeline).toHaveBeenCalledWith(request.runId, 'task')
  await expect(submit(event, job)).rejects.toThrow('STALE_PROFILE')
  expect(send.mock.calls).toEqual([['workbench:taskDelta', 'turn', 'first'], ['workbench:taskState', 'turn', { status: 'running' }]])
})
it('routes text only to the requesting frame while it remains trusted', async () => {
  const { registerConnection } = requireModule('../../../electron/workbench/ipc.cjs')
  const { event, main, frame } = setup()
  const send = vi.fn()
  Object.assign(frame, { send })
  const handlers = new Map()
  const submitAgentText = (_job: unknown, emit: (text: string) => void) => {
    emit('first')
    main.mainFrame = { url: frame.url }
    emit('late')
  }
  registerConnection({ handle: handlers.set.bind(handlers) }, () => main, () => ({ submitAgentText }))
  await expect(handlers.get('workbench:submitAgentText')(event, { localId: 'turn' })).rejects.toThrow()
  expect(send.mock.calls).toEqual([['workbench:agentDelta', 'turn', 'first']])
})
it('cancels once, ignores late timers and keeps a newer run independent', () => {
  vi.useFakeTimers()
  try {
    const kinds: string[] = []
    const journal = {
      start: () => ({ kind: 'run.started' }),
      append: (_id: string, kind: string) => ({ kind }),
    }
    const runtime = createRuntime(journal, (event: { kind: string }) => kinds.push(event.kind))
    runtime.start(request)
    expect(() => runtime.start({ ...request, runId: crypto.randomUUID() })).toThrow()
    runtime.stop(crypto.randomUUID())
    expect(runtime.active()).toBe(true)
    runtime.stop(request.runId)
    runtime.stop(request.runId)
    vi.runAllTimers()
    expect(kinds).toEqual(['run.started', 'run.cancelled'])
    expect(runtime.active()).toBe(false)
  } finally {
    vi.useRealTimers()
  }
})

it('rejects a renderer-specified URL, revision or profile and sanitizes key errors', async () => {
  const { registerConnection } = requireModule('../../../electron/workbench/ipc.cjs')
  const { event, main } = setup()
  const handlers = new Map()
  const connect = vi.fn(() => {
    throw Error('fixture-key-should-never-escape')
  })
  registerConnection(
    { handle: handlers.set.bind(handlers) },
    () => main,
    () => ({ connect }),
  )
  const list = handlers.get('workbench:listModels')
  const bind = handlers.get('workbench:bindProjectAsset')
  const args = [request.runId, 'task', 'project', 'images', 'id', 'a'.repeat(64)]
  for (const invalid of [[...args, {}], [...args.slice(0, 4), '../path', args[5]], [...args.slice(0, 5), {}]]) {
    await expect(bind(event, ...invalid)).rejects.toThrow('WORKBENCH_DENIED')
  }
  await expect(bind({ ...event, senderFrame: {} }, ...args)).rejects.toThrow('WORKBENCH_DENIED')
  const assets = handlers.get('workbench:listProjectAssets')
  for (const page of [-1, 0.5, '0', { projectId: 'other' }]) {
    await expect(assets(event, request.runId, 'task', page)).rejects.toThrow('WORKBENCH_DENIED')
  }
  await expect(assets(event, request.runId, 'task', 0, 'other')).rejects.toThrow('WORKBENCH_DENIED')
  await expect(assets({ ...event, senderFrame: {} }, request.runId, 'task', 0)).rejects.toThrow('WORKBENCH_DENIED')
  const balance = handlers.get('workbench:queryBalance')
  for (const method of ['chooseProject', 'previewProject', 'releaseProject', 'restoreProject', 'openFolderProject']) {
    const run = handlers.get('workbench:' + method)
    await expect(run(event)).rejects.toThrow('WORKBENCH_DENIED')
    await expect(run(event, request.runId, '../outside')).rejects.toThrow('WORKBENCH_DENIED')
    await expect(run(event, request.runId, 'task', 'path')).rejects.toThrow('WORKBENCH_DENIED')
    await expect(run({ ...event, senderFrame: {} }, request.runId, 'task')).rejects.toThrow('WORKBENCH_DENIED')
  }
  for (const arg of [{ selection: 'path', enabled: true }, { selection: request.runId, enabled: 'yes' },
    { selection: request.runId, enabled: true, root: 'C:/fake' }]) {
    await expect(handlers.get('workbench:setProjectReading')(event, request.runId, 'task', arg)).rejects.toThrow('WORKBENCH_DENIED')
  }
  await expect(handlers.get('workbench:openWorkspace')(event, 'other')).rejects.toThrow('WORKBENCH_DENIED')
  await expect(handlers.get('workbench:saveWorkspace')(event, '../other', {})).rejects.toThrow('WORKBENCH_DENIED')
  const saveDraft = handlers.get('workbench:saveDraft')
  await expect(handlers.get('workbench:saveReply')(event, request.runId, 'task', { delta: 'x' })).rejects.toThrow('WORKBENCH_DENIED')
  for (const args of [['session', '../other', ''], ['session', 'task', {}], ['session', 'task', '', 'other'], ['session', 'task', 'x'.repeat(2097153)]]) {
    await expect(saveDraft(event, ...args)).rejects.toThrow('WORKBENCH_DENIED')
  }
  await expect(handlers.get('workbench:textOptions')(event)).rejects.toThrow('WORKBENCH_DENIED')
  await expect(handlers.get('workbench:agentAccount')(event, 'other')).rejects.toThrow('WORKBENCH_DENIED')
  await expect(handlers.get('workbench:submitAgentText')({ ...event, senderFrame: {} }, { localId: 'turn' })).rejects.toThrow('WORKBENCH_DENIED')
  await expect(handlers.get('workbench:cancelAgentText')(event, '../bad')).rejects.toThrow('WORKBENCH_DENIED')
  await expect(balance(event, { apiKey: 'other' })).rejects.toThrow('WORKBENCH_DENIED')
  await expect(balance({ ...event, senderFrame: {} })).rejects.toThrow('WORKBENCH_DENIED')
  for (const req of [
    { profileId: 'foreign' },
    { profileId: 'workbench', revision: 'other' },
    { profileId: 'workbench', url: 'http://elsewhere' },
  ]) {
    await expect(list(event, req)).rejects.toThrow('WORKBENCH_DENIED')
  }
  const save = handlers.get('workbench:connect')
  const cancel = handlers.get('workbench:cancelConnect')
  await expect(cancel(event, 'other')).rejects.toThrow('WORKBENCH_DENIED')
  await expect(cancel({ ...event, senderFrame: {} })).rejects.toThrow('WORKBENCH_DENIED')
  await expect(handlers.get('workbench:importProfile')(event, 'key', 'target')).rejects.toThrow('WORKBENCH_DENIED')
  await expect(save(event, 'key', 'target')).rejects.toThrow('WORKBENCH_DENIED')
  await expect(save({ ...event, senderFrame: {} }, 'key')).rejects.toThrow('WORKBENCH_DENIED')
  expect(connect).not.toHaveBeenCalled()
  await expect(save(event, 'key')).rejects.toThrow(/^CONNECTION_FAILED$/)
})
