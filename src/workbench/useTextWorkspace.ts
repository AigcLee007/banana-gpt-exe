import { useEffect, useRef, useState } from 'react'
import { AGENT_INTERRUPTED_MESSAGE, sendTextInput } from '../lib/nativeAgent'
import { beginDesktopWork } from '../lib/desktopWorkActivity'
import { useStore } from '../store'
import type { TextTask, TextTurn, WorkspaceData, StoredConnection } from './runtime/contracts'
import type { TextChoice } from './TextChat'
import { canPersistDraft } from './workspaceStore'

function emptyTask(project: string): TextTask {
  return { id: crypto.randomUUID(), project, draft: '', turns: [] }
}

export function taskTitle(task: TextTask) {
  return task.turns[0]?.prompt.replace(/\s+/g, ' ').slice(0, 40) || (task.draft ? '未发送草稿' : '新建任务')
}

export function restoreWorkspace(saved: WorkspaceData | null, draft = ''): WorkspaceData {
  if (!saved) {
    const task = { ...emptyTask('local'), draft }
    return { active: task.id, projects: [{ id: 'local', name: '本地工作区' }], tasks: [task] }
  }
  return { ...saved, tasks: saved.tasks.map(task => ({ ...task, turns: task.turns.map(turn =>
    turn.status === 'running' ? { ...turn, status: 'error' as const, error: AGENT_INTERRUPTED_MESSAGE } : turn) })) }
}

export function textInput(task: TextTask, prompt: string) {
  const input: { role: 'user' | 'assistant'; content: string }[] = []
  for (const turn of task.turns) {
    if (turn.status !== 'done') continue
    input.push({ role: 'user', content: turn.prompt }, { role: 'assistant', content: turn.answer })
  }
  input.push({ role: 'user', content: prompt })
  return input
}

type Session = { session: string; data: WorkspaceData; runs: Map<string, AbortController> }

export function useTextWorkspace(generation: number, guestDraft: string, clearGuest: (value: string) => void) {
  const [login, setLogin] = useState<StoredConnection | null>(null)
  const [snapshot, setSnapshot] = useState<WorkspaceData>()
  const [warning, setWarning] = useState('')
  const current = useRef<Session | null>(null)
  const guest = useRef({ guestDraft, clearGuest })
  guest.current = { guestDraft, clearGuest }

  // Keep the latest version synchronously so a late delta never replaces another
  // task's edits. IPC writes are synchronous in the main process, in send order.
  async function commit(owner: Session, data: WorkspaceData, save = true) {
    if (owner !== current.current) return false
    owner.data = data
    setSnapshot(data)
    if (!save) return true
    const settings = useStore.getState().settings
    const tasks = data.tasks.map(task => canPersistDraft(settings, task.draft) ? task : { ...task, draft: '' })
    const finish = beginDesktopWork()
    try {
      await window.workbench!.saveWorkspace(owner.session, { ...data, tasks })
      if (current.current === owner && owner.data === data) setWarning('')
      return current.current === owner
    } catch {
      if (current.current === owner) setWarning('工作区未保存，请检查系统存储和账户连接。')
      return false
    } finally { finish() }
  }

  useEffect(() => {
    const bridge = window.workbench
    if (!bridge) return
    let live = true
    setLogin(null)
    setSnapshot(undefined)
    setWarning('')
    async function load() {
      const status = await bridge!.connectionStatus()
      if (!live) return
      setLogin(status)
      if (!status?.persistent) return
      const { session, data } = await bridge!.openWorkspace()
      if (!live) return
      const initial = restoreWorkspace(data, guest.current.guestDraft)
      if (data && guest.current.guestDraft) {
        const task = { ...emptyTask(initial.projects[0].id), draft: guest.current.guestDraft }
        initial.tasks.unshift(task)
        initial.active = task.id
      }
      const owner = { session, data: initial, runs: new Map<string, AbortController>() }
      current.current = owner
      if (guest.current.guestDraft) guest.current.clearGuest('')
      const needsSave = !data || Boolean(guest.current.guestDraft) ||
        data.tasks.some(task => task.turns.some(turn => turn.status === 'running'))
      await commit(owner, initial, needsSave)
    }
    void load().catch(() => { if (live) setWarning('工作区读取失败，原记录已保留。请检查账户和系统授权。') })
    return () => {
      live = false
      const owner = current.current
      current.current = null
      owner?.runs.forEach(run => run.abort())
    }
  }, [generation])

  function edit(id: string, update: (task: TextTask) => TextTask, save = true) {
    const owner = current.current
    if (!owner) return Promise.resolve(false)
    const data = owner.data
    return commit(owner, { ...data, tasks: data.tasks.map(task => task.id === id ? update(task) : task) }, save)
  }
  function select(id: string) {
    const owner = current.current
    if (owner) void commit(owner, { ...owner.data, active: id })
  }
  function create(project: string, name?: string) {
    const owner = current.current
    if (!owner) return
    const data = owner.data
    const task = emptyTask(project)
    void commit(owner, { active: task.id, tasks: [task, ...data.tasks],
      projects: name ? [...data.projects, { id: project, name }] : data.projects })
  }
  const active = snapshot?.tasks.find(task => task.id === snapshot.active)
  async function send(choice: TextChoice) {
    const owner = current.current
    if (!owner || !active || owner.runs.has(active.id)) return
    const prompt = active.draft.trim()
    if (!prompt) return
    const controller = new AbortController()
    const finish = beginDesktopWork()
    owner.runs.set(active.id, controller)
    const turn: TextTurn = { prompt, answer: '', status: 'running', error: '' }
    const update = (patch: Partial<TextTurn>, save = true) => {
      if (current.current !== owner || owner.runs.get(active.id) !== controller) return
      void edit(active.id, task => ({ ...task, turns: [...task.turns.slice(0, -1), { ...task.turns.at(-1)!, ...patch }] }), save)
    }
    try {
      const saved = await edit(active.id, task => ({ ...task, draft: '', turns: [...task.turns, turn] }))
      if (!saved) {
        if (current.current === owner) void edit(active.id, task => ({ ...task, turns: task.turns.slice(0, -1), draft: task.draft || prompt }), false)
        return
      }
      if (controller.signal.aborted) { update({ status: 'error', error: '已停止生成。' }); return }
      let answer = '', lastSave = 0
      const result = await sendTextInput(choice.accountId, choice.model, textInput(active, prompt), controller.signal, delta => {
        answer += delta
        const save = Date.now() - lastSave >= 500
        if (save) lastSave = Date.now()
        update({ answer }, save)
      })
      if (controller.signal.aborted) throw Error()
      update({ status: 'done', answer: result.text })
    } catch (error) {
      update({ status: 'error', error: controller.signal.aborted ? '已停止生成。' : (error as Error).message })
    } finally {
      owner.runs.delete(active.id)
      finish()
    }
  }
  return { login, snapshot, active, session: current.current?.session, warning, select, create, send,
    stop: () => active && current.current?.runs.get(active.id)?.abort(),
    draft: (draft: string) => { if (active) void edit(active.id, task => ({ ...task, draft })) },
  }
}
