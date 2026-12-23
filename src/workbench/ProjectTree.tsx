import { useEffect, useState } from 'react'
import { Icon } from './Icon'
import { taskTitle, type ProjectAction } from './useTextWorkspace'
import type { TextTask, WorkspaceData } from './runtime/contracts'

type Kind = 'project' | 'task'
type Props = {
  data: WorkspaceData
  select: (id: string) => void
  create: (project: string, name?: string) => void
  rename: (kind: Kind, id: string, name: string) => void
  archive: (id: string, archived: boolean) => void
  projectAction: (id: string, action: ProjectAction) => void
}

export function ProjectTree({ data, select, create, rename, archive, projectAction }: Props) {
  const [editing, setEditing] = useState<{ kind: Kind; id?: string }>()
  const [actions, setActions] = useState('')
  const [name, setName] = useState('')
  const [closed, setClosed] = useState(() => data.projects.filter(p =>
    !data.tasks.some(t => t.id === data.active && t.project === p.id)).map(p => p.id))
  const [showArchive, setShowArchive] = useState(false)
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
  const archiveCount = hidden.length + archived.length
  const recent = available.filter(t => !t.archived && t.opened && (t.title || t.draft || t.turns.length))
    .sort((a, b) => b.opened! - a.opened!).slice(0, 5)
  function edit(kind: Kind, id?: string, value = '') {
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
      <button className="ats-icon" aria-label="新建项目" onClick={() => edit('project')}><Icon name="plus" /></button>
    </div>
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
      {visible.map(project => {
        const expanded = !closed.includes(project.id)
        const tasks = available.filter(t => t.project === project.id && !t.archived)
        const menu = `project:${project.id}`
        const reason = tasks.some(t => t.turns.at(-1)?.status === 'running') ? '请先停止项目中的生成' :
          visible.length === 1 ? '至少保留一个项目' : ''
        return <div key={project.id}>
          <div className="ats-project">
            <button className="ats-n" title={project.name} aria-expanded={expanded} onClick={() => setClosed(expanded
              ? [...closed, project.id] : closed.filter(id => id !== project.id))}>
              <Icon name={project.pinned ? 'pin' : expanded ? 'fopen' : 'folder'} /><span className="truncate">{project.name}</span>
              <Icon name={expanded ? 'down' : 'right'} />
            </button>
            <button className="ats-icon" aria-label={`在${project.name}新建任务`} onClick={() => {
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
      <div className="ats-recents">
        {!!recent.length && <><div className="ats-label">最近任务</div>{recent.map(shortcut)}</>}
        {!!archiveCount && <>
          <button className="ats-n" aria-expanded={showArchive} onClick={() => setShowArchive(!showArchive)}>
            <Icon name={showArchive ? 'down' : 'right'} />已归档（{archiveCount}）
          </button>
          {showArchive && hidden.map(p => <button key={p.id} className="ats-n" aria-label={`恢复项目${p.name}`}
            onClick={() => projectAction(p.id, 'restore')}>
            <Icon name="folder" /><span className="truncate">{p.name}</span><small>恢复项目</small>
          </button>)}
          {showArchive && archived.map(shortcut)}
        </>}
      </div>
    </div>
  </>
}
