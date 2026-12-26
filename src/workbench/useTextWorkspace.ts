import { useEffect, useRef, useState } from 'react'
import { AGENT_INTERRUPTED_MESSAGE, ModelSelectionError, sendTask } from '../lib/nativeAgent'
import { beginDesktopWork } from '../lib/desktopWorkActivity'
import { useStore } from '../store'
import type { AgentBudget, CodeGrant, SelectedProject, TaskProgress, TextTask, TextTurn, WorkspaceData, StoredConnection, WorkbenchBridge } from './runtime/contracts'
import type { TextChoice } from './TextChat'
import { canPersistDraft } from './workspaceStore'

export type ProjectAction = 'pin' | 'archive' | 'restore'
type Preview = Awaited<ReturnType<WorkbenchBridge['previewProject']>>
type Folder = Partial<SelectedProject> & { label: string; busy: boolean; error: string; preview?: Preview; previous?: Preview }
const emptyFolder: Folder = { label: '', busy: false, error: '' }

function visible(data: WorkspaceData, project: string) {
  return data.projects.some(p => p.id === project && !p.archived)
}

function emptyTask(project: string): TextTask {
  return { id: crypto.randomUUID(), project, draft: '', turns: [], opened: Date.now() }
}

export function taskTitle(task: TextTask) {
  return task.title || task.turns[0]?.prompt.replace(/\s+/g, ' ').slice(0, 40) || (task.draft ? '未发送草稿' : '新建任务')
}

function activate(data: WorkspaceData, id: string) {
  const opened = Math.max(Date.now(), ...data.tasks.map(t => (t.opened ?? 0) + 1))
  return { ...data, active: id, tasks: data.tasks.map(t => t.id === id ? { ...t, opened } : t) }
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

type Session = {
  session: string; mediaPartition?: string; data: WorkspaceData; runs: Map<string, AbortController>
  persisted?: WorkspaceData; revision: number; pending?: 'draft' | 'other'; folderTask?: string
}

export function useTextWorkspace(generation: number, guestDraft: string, clearGuest: (value: string) => void) {
  const [login, setLogin] = useState<StoredConnection | null>(null)
  const [snapshot, setSnapshot] = useState<WorkspaceData>()
  const [warning, setWarning] = useState('')
  const [waitBeforeDowngrade, setWaitBeforeDowngrade] = useState(false)
  const [folder, setFolder] = useState<Folder>(emptyFolder)
  const [folders, setFolders] = useState(new Map<string, string>())
  const current = useRef<Session | null>(null)
  const folderRequest = useRef(0)
  function labelFolder(id: string, label?: string) {
    setFolders(previous => {
      if (previous.get(id) === label) return previous
      const next = new Map(previous)
      if (label) next.set(id, label)
      else next.delete(id)
      return next
    })
  }
  function resetFolder(busy = false) {
    setFolder({ ...emptyFolder, busy })
    return ++folderRequest.current
  }
  // Switching tasks revokes the live selection in main. Only restore it
  // after the new task (and any newly opened folder) has been committed.
  async function restoreFolder(owner: Session, task: string, ticket: number) {
    if (current.current !== owner || owner.data.active !== task || folderRequest.current !== ticket) return
    const project = owner.data.tasks.find(t => t.id === task)!.project
    try {
      const selected = await window.workbench?.restoreProject?.(owner.session, task)
      if (ticket !== folderRequest.current) return
      labelFolder(project, selected?.label)
      setFolder({ ...emptyFolder, ...selected })
    } catch {
      if (ticket !== folderRequest.current) return
      labelFolder(project)
      setFolder({ ...emptyFolder, error: '目录已变化或无法访问，请重新选择。' })
    }
  }
  async function previewFolder() {
    const owner = current.current
    if (!owner || !folder.label || folder.busy) return
    const task = owner.data.active
    const ticket = ++folderRequest.current
    setFolder(previous => ({ ...previous, busy: true, error: '' }))
    try {
      const preview = await window.workbench!.previewProject(owner.session, task)
      if (ticket !== folderRequest.current) return
      setFolder(previous => ({ ...previous, busy: false, preview, previous: previous.preview }))
    } catch {
      if (ticket !== folderRequest.current) return
      labelFolder(owner.data.tasks.find(t => t.id === task)!.project)
      setFolder({ ...emptyFolder, error: '目录已变化或无法访问，请重新选择。' })
      void window.workbench!.releaseProject(owner.session, task).catch(() => {})
    }
  }
  async function changeFolder(remove = false) {
    const owner = current.current
    if (!owner || folder.busy) return
    const task = owner.data.active
    const project = owner.data.tasks.find(t => t.id === task)!.project
    const ticket = ++folderRequest.current
    setFolder(previous => ({ ...previous, busy: true, error: '' }))
    try {
      if (remove) {
        await window.workbench!.releaseProject(owner.session, task)
        if (ticket === folderRequest.current) {
          labelFolder(project)
          resetFolder()
        }
        return
      }
      const selected = await window.workbench!.chooseProject(owner.session, task)
      if (ticket === folderRequest.current) {
        if (selected) labelFolder(project, selected.label)
        setFolder(previous => selected ? { ...emptyFolder, ...selected } : { ...previous, busy: false })
      }
    } catch (error) {
      if (ticket !== folderRequest.current) return
      const stale = String(error).endsWith('STALE_PROFILE')
      setFolder(previous => ({ ...(stale ? emptyFolder : previous), busy: false, preview: undefined, previous: undefined,
        error: stale ? '任务已变化，请重新打开工作台。' : remove ? '解除失败，请重新打开工作台。' : '此目录不可用，请选择普通项目文件夹。' }))
    }
  }
  async function setProjectReading(enabled: boolean) {
    const owner = current.current
    if (!owner || !folder.selection || folder.busy) return
    const task = owner.data.active
    const ticket = ++folderRequest.current
    setFolder(previous => ({ ...previous, busy: true, error: '' }))
    try {
      const selected = await window.workbench!.setProjectReading(owner.session, task, { selection: folder.selection, enabled })
      if (ticket === folderRequest.current) setFolder(previous => ({ ...previous, paused: !enabled, ...selected, busy: false }))
    } catch {
      if (ticket !== folderRequest.current) return
      labelFolder(owner.data.tasks.find(t => t.id === task)!.project)
      setFolder({ ...emptyFolder, error: '未能切换项目读取状态，请重新选择目录。' })
    }
  }
  async function openFolderProject() {
    const owner = current.current
    if (!owner || folder.busy) return false
    const task = owner.data.active
    const ticket = ++folderRequest.current
    setFolder(previous => ({ ...previous, busy: true, error: '' }))
    try {
      const selected = await window.workbench!.openFolderProject(owner.session, task)
      if (ticket !== folderRequest.current) return false
      if (!selected) return false
      const { id, label } = selected
      const data = owner.data
      const existing = data.projects.find(project => project.id === id)
      const recent = data.tasks.filter(t => t.project === id && !t.archived)
        .sort((a, b) => (b.opened ?? 0) - (a.opened ?? 0))[0]
      if (data.tasks.find(t => t.id === task)?.project === id) {
        if (!folder.selection) await restoreFolder(owner, task, ticket)
        return true
      }
      if ((!recent && data.tasks.length >= 5000) || (!existing && data.projects.length >= 500)) {
        setWarning('项目或任务数量已达上限。')
        return false
      }
      const base = label.trim() || '本地项目'
      let name = base.slice(0, 80)
      for (let i = 2; !existing && data.projects.some(p => p.name === name || folders.get(p.id) === name); i++) {
        const suffix = ` (${i})`
        name = base.slice(0, 80 - suffix.length) + suffix
      }
      const projects = existing ? data.projects.map(p => p.id === id ? { ...p, archived: false } : p)
        : [...data.projects, { id, name }]
      const next = recent ?? emptyTask(id)
      const tasks = recent ? data.tasks : [next, ...data.tasks]
      return await commit(owner, activate({ active: next.id, projects, tasks }, next.id))
    } catch {
      if (ticket === folderRequest.current)
        setFolder(previous => ({ ...previous, error: '此目录不可用，请选择普通项目文件夹。' }))
      return false
    } finally {
      if (ticket === folderRequest.current) setFolder(previous => ({ ...previous, busy: false }))
    }
  }
  const guest = useRef({ guestDraft, clearGuest })
  guest.current = { guestDraft, clearGuest }

  // Keep the latest version synchronously so a late delta never replaces another
  // task's edits. IPC writes are synchronous in the main process, in send order.
  async function commit(owner: Session, data: WorkspaceData, save = true, draft?: string, replyId?: string) {
    if (owner !== current.current) return false
    const restore = save && owner.folderTask !== data.active ? resetFolder(true) : undefined
    if (restore) owner.folderTask = data.active
    owner.data = data
    setSnapshot(data)
    if (!save) {
      if (!replyId) owner.persisted = undefined
      return true
    }
    // A skipped streaming frame changes the UI, not the acknowledged offset.
    // Overlapping writes of different kinds fall back to a complete snapshot.
    const revision = ++owner.revision
    // Older readers cannot open a workspace while any task has unmerged fragments.
    const running = data.tasks.some(task => task.turns.at(-1)?.status === 'running')
    if (running) setWaitBeforeDowngrade(true)
    const persisted = owner.persisted
    const draftOnly = !!persisted && owner.pending !== 'other' && draft !== undefined
    const previous = replyId && !owner.pending ? persisted?.tasks.find(t => t.id === replyId)?.turns.at(-1) : undefined
    const turns = replyId ? data.tasks.find(t => t.id === replyId)?.turns : undefined
    const last = turns?.at(-1)
    const append = previous?.status === 'running' && last?.answer.startsWith(previous.answer)
    let acknowledged = persisted
    owner.pending = draftOnly ? 'draft' : 'other'
    const settings = useStore.getState().settings
    const finish = beginDesktopWork()
    try {
      if (draftOnly) {
        await window.workbench!.saveDraft(owner.session, data.active, canPersistDraft(settings, draft) ? draft : '')
      } else if (append && persisted && replyId && previous && turns && last) {
        await window.workbench!.saveReply(owner.session, replyId, {
          count: turns.length, offset: previous.answer.length, delta: last.answer.slice(previous.answer.length),
          status: last.status, error: last.error,
        })
        acknowledged = { ...persisted, tasks: persisted.tasks.map(t => t.id === replyId ? { ...t, turns } : t) }
      } else {
        const tasks = data.tasks.map(task => canPersistDraft(settings, task.draft) ? task : { ...task, draft: '' })
        await window.workbench!.saveWorkspace(owner.session, { ...data, tasks })
        acknowledged = data
      }
      if (restore) void restoreFolder(owner, data.active, restore)
      if (current.current === owner && owner.revision === revision) {
        owner.pending = undefined
        owner.persisted = acknowledged
        if (!running) setWaitBeforeDowngrade(false)
        setWarning('')
      }
      return current.current === owner
    } catch {
      if (current.current === owner && !draftOnly && !append && owner.data.active === data.active) {
        owner.folderTask = undefined
        resetFolder()
      }
      if (current.current === owner && owner.revision === revision) {
        owner.pending = undefined
        owner.persisted = undefined
        setWarning('工作区未保存，请检查系统存储和账户连接。')
      }
      return false
    } finally { finish() }
  }

  useEffect(() => {
    const bridge = window.workbench
    if (!bridge) return
    let live = true
    setLogin(null)
    setSnapshot(undefined)
    setWaitBeforeDowngrade(false)
    setWarning('')
    resetFolder()
    setFolders(new Map())
    async function load() {
      const status = await bridge!.connectionStatus()
      if (!live) return
      setLogin(status)
      if (!status?.persistent) return
      const { session, data, mediaPartition, folders } = await bridge!.openWorkspace()
      if (!live) {
        void bridge!.leaveWorkspace(session).catch(() => {})
        return
      }
      const initial = restoreWorkspace(data, guest.current.guestDraft)
      if (data && guest.current.guestDraft) {
        const task = { ...emptyTask(initial.tasks.find(t => t.id === initial.active)!.project), draft: guest.current.guestDraft }
        initial.tasks.unshift(task)
        initial.active = task.id
      }
      const owner: Session = { session, mediaPartition, data: initial, runs: new Map(), revision: 0 }
      current.current = owner
      setFolders(new Map(folders?.map(({ id, label }) => [id, label])))
      if (guest.current.guestDraft) guest.current.clearGuest('')
      const interrupted = data?.tasks.some(task => task.turns.some(turn => turn.status === 'running'))
      if (interrupted) setWaitBeforeDowngrade(true)
      const needsSave = !data || Boolean(guest.current.guestDraft) || interrupted
      if (needsSave) await commit(owner, initial)
      else {
        owner.persisted = initial
        owner.folderTask = initial.active
        setSnapshot(initial)
        void restoreFolder(owner, initial.active, resetFolder(true))
      }
    }
    void load().catch(() => { if (live) setWarning('工作区读取失败，原记录已保留。请检查账户和系统授权。') })
    return () => {
      live = false
      const owner = current.current
      current.current = null
      folderRequest.current++
      if (owner) void bridge.leaveWorkspace(owner.session).catch(() => {})
      owner?.runs.forEach(run => run.abort())
    }
  }, [generation])

  function edit(id: string, update: (task: TextTask) => TextTask, save = true, reply = false) {
    const owner = current.current
    if (!owner) return Promise.resolve(false)
    const data = owner.data
    return commit(owner, { ...data, tasks: data.tasks.map(task => task.id === id ? update(task) : task) }, save, undefined, reply ? id : undefined)
  }
  function select(id: string) {
    const owner = current.current
    if (owner?.data.tasks.some(t => t.id === id && !t.archived && visible(owner.data, t.project))) void commit(owner, activate(owner.data, id))
  }
  function projectAction(id: string, action: ProjectAction) {
    const owner = current.current
    const project = owner?.data.projects.find(p => p.id === id)
    if (!owner || !project || Boolean(project.archived) !== (action === 'restore')) return
    const { projects, tasks, active } = owner.data
    if (action === 'archive' && tasks.some(t => t.project === id && owner.runs.has(t.id))) return
    const changed = action === 'pin' ? { ...project, pinned: !project.pinned } : { ...project, archived: action === 'archive' }
    const data = { ...owner.data, projects: projects.map(p => p.id === id ? changed : p) }
    if (action === 'pin' || (action === 'archive' && !tasks.some(t => t.id === active && t.project === id))) {
      return void commit(owner, data)
    }
    const targets = new Set(data.projects.filter(p => !p.archived && (action !== 'restore' || p.id === id)).map(p => p.id))
    const [target] = targets
    if (!target) return
    const recent = tasks.filter(t => targets.has(t.project) && !t.archived).sort((a, b) => (b.opened ?? 0) - (a.opened ?? 0))[0]
    if (!recent && tasks.length >= 5000) return setWarning('任务已达上限，请先恢复另一项任务。')
    const next = recent ?? emptyTask(target)
    if (!recent) data.tasks = [next, ...tasks]
    void commit(owner, activate(data, next.id))
  }
  function rename(kind: 'project' | 'task', id: string, value: string) {
    const owner = current.current
    const name = value.trim()
    if (!owner || !name || name.length > 80) return
    if (kind === 'task') return void edit(id, task => ({ ...task, title: name }))
    const data = owner.data
    if (data.projects.some(p => p.id !== id && p.name === name)) return
    void commit(owner, { ...data, projects: data.projects.map(p => p.id === id ? { ...p, name } : p) })
  }
  function archive(id: string, archived: boolean) {
    const owner = current.current
    const task = owner?.data.tasks.find(t => t.id === id)
    if (!owner || !task || !visible(owner.data, task.project) || owner.runs.has(id) || Boolean(task.archived) === archived) return
    const data = { ...owner.data, tasks: owner.data.tasks.map(t => t.id === id ? { ...t, archived } : t) }
    if (archived && data.active !== id) return void commit(owner, data)
    let next = id
    if (archived) {
      const sibling = data.tasks.find(t => t.project === task.project && !t.archived)
      const target = sibling ?? (data.tasks.length >= 5000 ? data.tasks.find(t => !t.archived && visible(data, t.project)) : emptyTask(task.project))
      if (!target) return setWarning('任务已达上限，请先恢复另一项任务。')
      if (!sibling && data.tasks.length < 5000) data.tasks.unshift(target)
      next = target.id
    }
    void commit(owner, activate(data, next))
  }
  function create(project: string, name?: string) {
    const owner = current.current
    if (!owner) return
    const data = owner.data
    if (!name && !visible(data, project)) return
    if (data.tasks.length >= 5000 || (name && data.projects.length >= 500)) return setWarning('项目或任务数量已达上限。')
    const task = emptyTask(project)
    void commit(owner, activate({ active: task.id, tasks: [task, ...data.tasks],
      projects: name ? [...data.projects, { id: project, name }] : data.projects }, task.id))
  }
  const active = snapshot?.tasks.find(task => task.id === snapshot.active)
  const [recent, setRecent] = useState<{ owner: Session; task: string; state: TaskProgress | null }>()
  const [past, setPast] = useState<{ owner: Session; task: string; rows: TaskProgress[] }>()
  const readTicket = useRef(0)
  const activeId = active?.id
  const session = current.current?.session
  const progress = recent && recent.owner === current.current && recent.task === activeId ? recent.state : null
  const timeline = past && past.owner === current.current && past.task === activeId ? past.rows : undefined
  const turnCount = active?.turns.length ?? 0
  useEffect(() => {
    const owner = current.current
    if (!owner || !activeId || turnCount < 2 || !window.workbench?.taskTimeline) {
      setPast(undefined)
      return
    }
    let active = true
    void window.workbench.taskTimeline(owner.session, activeId).then(rows => {
      if (active && current.current === owner && owner.data.active === activeId)
        setPast({ owner, task: activeId, rows })
    }, () => {
      if (active && current.current === owner && owner.data.active === activeId)
        setWarning('暂时无法读取历史执行记录，原始问答已保留。')
    })
    return () => { active = false }
  }, [activeId, session, turnCount])
  function show(owner: Session, task: string, state: TaskProgress | null) {
    if (current.current !== owner || owner.data.active !== task) return
    readTicket.current++
    setRecent({ owner, task, state })
  }
  function refresh(owner: Session, task: string) {
    if (current.current !== owner || owner.data.active !== task) return
    const ticket = ++readTicket.current
    void window.workbench!.taskProgress(owner.session, task).then(state => {
      if (ticket === readTicket.current) show(owner, task, state)
    }, () => {
      if (ticket === readTicket.current && current.current === owner && owner.data.active === task)
        setWarning('暂时无法读取任务进度，请重新打开任务核对。')
    })
  }
  useEffect(() => {
    const owner = current.current
    setRecent(undefined)
    if (owner && activeId) refresh(owner, activeId)
    return () => { readTicket.current++ }
  }, [activeId, session])

  async function send(choice: TextChoice, options: {
    agent?: boolean; budget?: AgentBudget; documents?: boolean; resume?: string; code?: CodeGrant; onUnavailable?: () => void
  } = {}) {
    const owner = current.current
    if (!owner || !active || owner.data.active !== active.id || owner.runs.has(active.id)) return
    const prior = active.turns.at(-1)
    if (options.resume && (prior?.status !== 'error' || progress?.turn !== active.turns.length ||
      progress.status !== 'paused' || progress.id !== options.resume)) return setWarning('任务进度已变化，请重新打开任务核对。')
    const mode = options.agent ? choice.engine : 'chat'
    if (folder.busy || owner.folderTask !== active.id) return
    if (options.code && (!mode || (mode === 'chat' && options.code.access !== 'read') || folder.paused ||
        !folder.selection || folder.selection !== options.code.selection)) return setWarning('目录状态已变化，请重新检查项目文件夹。')
    if (mode === 'chat' && choice.agentOnly) return setWarning('该模型仅支持智能体，请切换模式。')
    if (!mode) return setWarning('该模型仅支持对话，请切换模型或改用对话模式。')
    const prompt = options.resume ? prior!.prompt : active.draft.trim()
    if (!prompt) return
    if (new TextEncoder().encode(prompt).length > 512 * 1024) return setWarning('本次提问超过 512 KB，请缩短选段。草稿已保留。')
    const controller = new AbortController()
    const finish = beginDesktopWork()
    owner.runs.set(active.id, controller)
    const turn: TextTurn = { prompt, answer: options.resume ? prior!.answer : '', status: 'running', error: '' }
    const count = active.turns.length + (options.resume ? 0 : 1)
    const update = (patch: Partial<TextTurn>, save = true) => {
      if (current.current !== owner || owner.runs.get(active.id) !== controller) return
      void edit(active.id, task => ({ ...task, turns: [...task.turns.slice(0, -1), { ...task.turns.at(-1)!, ...patch }] }), save, true)
    }
    try {
      const saved = await edit(active.id, task => options.resume
        ? { ...task, turns: [...task.turns.slice(0, -1), turn] }
        : { ...task, draft: '', turns: [...task.turns, turn] })
      if (!saved) {
        if (current.current === owner) void edit(active.id, task => ({ ...task, turns: active.turns,
          draft: options.resume ? task.draft : task.draft || active.draft }), false)
        return
      }
      if (controller.signal.aborted) { update({ status: 'error', error: '已停止生成。' }); return }
      show(owner, active.id, null)
      let answer = '', lastSave = 0
      const result = await sendTask({ session: owner.session, task: active.id, project: active.project, turn: count,
        accountId: choice.accountId, model: choice.model, mode, documents: mode !== 'chat' && !!options.documents,
        resume: options.resume ?? null, ...(choice.effort ? { effort: choice.effort } : {}),
        ...(options.budget && mode !== 'chat' ? { budget: options.budget } : {}), ...(options.code ? { code: options.code } : {}) }, controller.signal, delta => {
        answer += delta
        const save = Date.now() - lastSave >= 500
        if (save) lastSave = Date.now()
        update({ answer }, save)
      }, state => {
        if (owner.runs.get(active.id) === controller && state.turn === count) show(owner, active.id, state)
      })
      update({ status: 'done', answer: result.text })
    } catch (error) {
      if (current.current === owner && owner.data.active === active.id && error instanceof ModelSelectionError)
        options.onUnavailable?.()
      update({ status: 'error', error: controller.signal.aborted ? '已停止生成。已发出的请求仍可能计费。' : (error as Error).message })
      refresh(owner, active.id)
    } finally {
      owner.runs.delete(active.id)
      finish()
    }
  }
  return { login, snapshot, active, mediaPartition: current.current?.mediaPartition, session, progress, timeline, warning, select, create, rename, archive, projectAction, send,
    folder, folders, changeFolder, previewFolder, setProjectReading, openFolderProject, waitBeforeDowngrade,
    stop: () => {
      if (!active) return
      current.current?.runs.get(active.id)?.abort()
    },
    draft: (draft: string) => {
      const owner = current.current
      if (!owner || active?.id !== owner.data.active) return
      const tasks = owner.data.tasks.map(t => t.id === active.id ? { ...t, draft } : t)
      void commit(owner, { ...owner.data, tasks }, true, draft)
    },
  }
}
