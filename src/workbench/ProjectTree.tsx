import { useEffect, useState } from 'react'
import { Icon } from './Icon'
import { taskTitle, type ProjectAction } from './useTextWorkspace'
import type { TextTask, WorkspaceData } from './runtime/contracts'
import './projectTree.css'

type Kind = 'project' | 'task'
function matchesTask(task: TextTask, keyword: string) {
  return taskTitle(task).toLowerCase().includes(keyword) || task.draft.toLowerCase().includes(keyword) ||
    task.turns.some(turn => turn.prompt.toLowerCase().includes(keyword) || turn.answer.toLowerCase().includes(keyword))
}
type Props = {
  data: WorkspaceData
  folders?: ReadonlyMap<string, string>
  openFolder?: () => void
  folderBusy?: boolean
  select: (id: string) => void
  create: (project: string, name?: string) => void
  rename: (kind: Kind, id: string, name: string) => void
  archive: (id: string, archived: boolean) => void
  projectAction: (id: string, action: ProjectAction) => void
}

export function ProjectTree({ data, folders, openFolder, folderBusy, select, create, rename, archive, projectAction }: Props) {
  const [editing, setEditing] = useState<{ kind: Kind; id?: string }>()
  const [actions, setActions] = useState('')
  const [name, setName] = useState('')
  const [closed, setClosed] = useState(() => data.projects.filter(p =>
    !data.tasks.some(t => t.id === data.active && t.project === p.id)).map(p => p.id))
  const [showArchive, setShowArchive] = useState(false)
  const [archiveQuery, setArchiveQuery] = useState('')
  const [search, setSearch] = useState<string>()
  const [filter, setFilter] = useState('全部')
  const [resultClosed, setResultClosed] = useState<string[]>([])
  const keyword = search?.trim().toLowerCase() ?? ''
  const filtering = !!keyword || filter !== '全部'
  const folded = filtering ? resultClosed : closed
  const setFolded = filtering ? setResultClosed : setClosed
  function changeSearch(value?: string) {
    if (value === undefined) setFilter('全部')
    setSearch(value)
    setResultClosed([])
    setActions('')
  }
  const duplicate = editing?.kind === 'project' && data.projects.some(p => p.id !== editing.id && p.name === name.trim())
  const projects = new Map(data.projects.map(p => [p.id, p.name]))
  const activeProject = data.tasks.find(t => t.id === data.active)?.project
  useEffect(() => {
    setClosed(ids => ids.filter(id => id !== activeProject))
    setActions('')
  }, [activeProject, data.active])
  const visible = data.projects.filter(p => !p.archived).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))
  const hidden = data.projects.filter(p => p.archived)
  const hiddenIds = new Set(hidden.map(p => p.id))
  const available = data.tasks.filter(t => !hiddenIds.has(t.project))
  const archived = available.filter(t => t.archived)
  const groups = new Map<string, TextTask[]>()
  for (const task of available) {
    if (task.archived) continue
    const group = groups.get(task.project) ?? []
    group.push(task)
    groups.set(task.project, group)
  }
  const results = visible.flatMap(project => {
    const all = groups.get(project.id) ?? []
    const match = project.name.toLowerCase().includes(keyword) || folders?.get(project.id)?.toLowerCase().includes(keyword)
    const tasks = !filtering ? all : all.filter(t => {
      if (!match && !matchesTask(t, keyword)) return false
      if (filter === '草稿') return !!t.draft.trim()
      if (filter === '有回复') return t.turns.some(turn => !!turn.answer.trim())
      return true
    })
    return !filtering || (match && filter === '全部') || tasks.length ? [{ project, tasks, all }] : []
  })
  const archiveCount = hidden.length + archived.length
  const archiveKey = archiveQuery.trim().toLowerCase()
  const matchingProjects = hidden.filter(p => p.name.toLowerCase().includes(archiveKey))
  const matchingTasks = archived.filter(t => projects.get(t.project)?.toLowerCase().includes(archiveKey)
    || matchesTask(t, archiveKey))
  const expandAll = results.some(({ project }) => folded.includes(project.id))
  const recent = available.filter(t => !t.archived && t.opened && (t.title || t.draft || t.turns.length))
    .sort((a, b) => b.opened! - a.opened!).slice(0, 5)
  function edit(kind: Kind, id?: string, value = '') {
    changeSearch()
    setActions('')
    setEditing({ kind, id })
    setName(value)
  }
  function open(task: TextTask) {
    setClosed(ids => ids.filter(id => id !== task.project))
    setActions('')
    if (task.archived) archive(task.id, false)
    else select(task.id)
  }
  function shortcut(task: TextTask) {
    const label = `${projects.get(task.project)} · ${taskTitle(task)}`
    return <button key={task.id} className="ats-n" title={label} aria-label={`${task.archived ? '恢复' : '打开'}${label}`} onClick={() => open(task)}>
      <Icon name="file" /><span className="truncate">{taskTitle(task)}</span>
      <small className="truncate">{task.archived ? '恢复 · ' : ''}{projects.get(task.project)}</small>
    </button>
  }
  return <>
    <div className="ats-label">项目
      {!!results.length && <button className="ats-tree-search" onClick={() => {
        setActions('')
        setFolded(expandAll ? [] : results.map(({ project }) => project.id))
      }}>{expandAll ? '展开全部' : '收起全部'}</button>}
      <button className="ats-tree-search" aria-expanded={search !== undefined}
        onClick={() => changeSearch(search === undefined ? '' : undefined)}>{search === undefined ? '搜索' : '退出搜索'}</button>
      <button className="ats-icon" aria-label="新建项目" title="新建空白项目分组" onClick={() => edit('project')}><Icon name="plus" /></button>
    </div>
    {openFolder && <button className="ats-n ats-open-folder" disabled={folderBusy}
      title="打开本机文件夹，在项目中直接对话" onClick={() => {
        setEditing(undefined)
        changeSearch()
        openFolder()
      }}><Icon name="fopen" />打开项目文件夹</button>}
    {search !== undefined && <div className="ats-tree-filters">
      <input autoFocus type="search" aria-label="搜索项目或任务" placeholder="项目、任务、草稿或对话" value={search}
        onChange={e => changeSearch(e.target.value)} onKeyDown={e => {
          e.stopPropagation()
          if (e.key === 'Escape' && !e.nativeEvent.isComposing) changeSearch()
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && keyword) {
            const first = results.find(row => row.tasks.length)?.tasks[0]
            if (first) { open(first); changeSearch() }
          }
        }} />
      <div role="group" aria-label="按任务状态筛选">
        {['全部', '草稿', '有回复'].map(label => <button key={label} aria-pressed={filter === label}
          onClick={() => { setFilter(label); changeSearch(search) }}>{label}</button>)}
      </div>
      {!results.length && <small role="status">没有匹配的项目或任务</small>}
      {keyword && results.some(row => row.tasks.length) && <small role="status">
        匹配 {results.reduce((total, row) => total + row.tasks.length, 0)} 个任务 · 回车打开首项
      </small>}
    </div>}
    {editing && <form className="ats-create" onKeyDown={e => {
      e.stopPropagation()
      if (e.key === 'Escape') setEditing(undefined)
    }} onSubmit={e => {
      e.preventDefault()
      if (!name.trim() || duplicate) return
      if (editing.id) rename(editing.kind, editing.id, name.trim())
      else create(crypto.randomUUID(), name.trim())
      setEditing(undefined)
    }}>
      <input key={editing.id ?? 'new'} autoFocus aria-label={editing.kind === 'project' ? '项目名称' : '任务名称'} placeholder="输入名称" maxLength={80} value={name} onChange={e => setName(e.target.value)} />
      <small>{duplicate ? '项目名已存在' : editing.id ? '重命名' : '仅分组任务，不访问磁盘目录'}</small>
      <button type="button" onClick={() => setEditing(undefined)}>取消</button>
      <button type="submit" disabled={!name.trim() || duplicate}>{editing.id ? '保存' : '创建'}</button>
    </form>}
    <div className="ats-tree" onKeyDown={e => { if (e.key === 'Escape') setActions('') }}>
      {results.map(({ project, tasks, all }) => {
        const expanded = !folded.includes(project.id)
        const folder = folders?.get(project.id)
        const menu = `project:${project.id}`
        const runningCount = all.filter(t => t.turns.at(-1)?.status === 'running').length
        const drafts = all.filter(t => t.draft.trim()).length
        const summary = `${all.length} 个任务，${drafts} 个草稿，${runningCount} 个回复中` +
          (filtering ? `，匹配 ${tasks.length} 个` : '')
        const reason = runningCount ? '请先停止项目中的生成' :
          visible.length === 1 ? '至少保留一个项目' : ''
        return <div key={project.id}>
          <div className="ats-project" data-folder={!!folder || undefined}>
            <button className="ats-n" title={folder ? `${project.name} · 本机文件夹 ${folder}` : `${project.name} · 未关联文件夹`}
              aria-description={summary} aria-expanded={expanded} onClick={() => {
                if (folder && project.id !== activeProject && !filtering) {
                  const latest = all.reduce<TextTask | undefined>((recent, task) =>
                    !recent || (task.opened ?? 0) > (recent.opened ?? 0) ? task : recent, undefined)
                  if (latest) open(latest)
                  else create(project.id)
                  return
                }
                setFolded(expanded ? [...folded, project.id] : folded.filter(id => id !== project.id))
              }}>
              <Icon name={project.pinned ? 'pin' : !folder ? 'desk' : expanded ? 'fopen' : 'folder'} /><span className="truncate">{project.name}</span>
              <small className="ats-tree-count" aria-hidden="true" title={summary} data-running={!!runningCount}>
                {filtering ? `${tasks.length}/${all.length}` : all.length}
              </small>
              <Icon name={expanded ? 'down' : 'right'} />
            </button>
            <button className="ats-icon" aria-label={`在${project.name}新建任务`} onClick={() => {
              changeSearch()
              setClosed(closed.filter(id => id !== project.id))
              create(project.id)
            }}><Icon name="plus" /></button>
            <button className="ats-icon" title="项目操作" aria-label={`项目操作${project.name}`} aria-expanded={actions === menu}
              onClick={() => setActions(actions === menu ? '' : menu)}><Icon name="more" /></button>
          </div>
          {actions === menu && <div className="ats-project-actions">
            <button onClick={() => { setActions(''); projectAction(project.id, 'pin') }}>{project.pinned ? '取消固定' : '固定'}</button>
            <button onClick={() => edit('project', project.id, project.name)}>重命名</button>
            <button disabled={!!reason} title={reason} onClick={() => { setActions(''); projectAction(project.id, 'archive') }}>归档项目</button>
          </div>}
          {expanded && <div className="ats-pages">
            {tasks.map(task => {
              const title = taskTitle(task)
              const running = task.turns.at(-1)?.status === 'running'
              return <div key={task.id}>
                <div className="ats-task-row">
                  <button title={title} aria-current={data.active === task.id ? 'page' : undefined} onClick={() => open(task)}>
                    {data.active === task.id && <span />}<div className="truncate">{title}</div>
                    {running ? <small>回复中</small> : task.draft && <small>草稿</small>}
                  </button>
                  <button className="ats-icon" aria-label={`任务操作${title}`} aria-expanded={actions === task.id}
                    onClick={() => setActions(actions === task.id ? '' : task.id)}><Icon name="more" /></button>
                </div>
                {actions === task.id && <div className="ats-task-actions">
                  <button onClick={() => edit('task', task.id, title)}>重命名</button>
                  <button disabled={running} title={running ? '请先停止生成' : undefined} onClick={() => { setActions(''); archive(task.id, true) }}>归档</button>
                </div>}
              </div>
            })}
          </div>}
        </div>
      })}
      {!filtering && <div className="ats-recents">
        {!!recent.length && <><div className="ats-label">最近任务</div>{recent.map(shortcut)}</>}
        {!!archiveCount && <>
          <button className="ats-n" aria-expanded={showArchive} onClick={() => { setArchiveQuery(''); setShowArchive(!showArchive) }}>
            <Icon name={showArchive ? 'down' : 'right'} />已归档（{archiveCount}）
          </button>
          {showArchive && <div className="ats-tree-filters">
            <input type="search" aria-label="搜索归档" placeholder="搜索归档" value={archiveQuery}
              onChange={e => setArchiveQuery(e.target.value)} onKeyDown={e => {
                e.stopPropagation()
                if (e.key === 'Escape' && !e.nativeEvent.isComposing) setArchiveQuery('')
              }} />
            {!matchingProjects.length && !matchingTasks.length && <small role="status">没有匹配的归档</small>}
          </div>}
          {showArchive && matchingProjects.map(p => <button key={p.id} className="ats-n" aria-label={`恢复项目${p.name}`}
            onClick={() => projectAction(p.id, 'restore')}>
            <Icon name="folder" /><span className="truncate">{p.name}</span><small>恢复项目</small>
          </button>)}
          {showArchive && matchingTasks.map(shortcut)}
        </>}
      </div>}
    </div>
  </>
}
