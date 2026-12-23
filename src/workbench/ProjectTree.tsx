import { useState } from 'react'
import { Icon } from './Icon'
import { taskTitle } from './useTextWorkspace'
import type { WorkspaceData } from './runtime/contracts'

type Props = {
  data: WorkspaceData
  select: (id: string) => void
  create: (project: string, name?: string) => void
}

export function ProjectTree({ data, select, create }: Props) {
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [closed, setClosed] = useState<string[]>([])
  const duplicate = data.projects.some(p => p.name === name.trim())
  return <>
    <div className="ats-label">项目
      <button className="ats-icon" aria-label="新建项目" onClick={() => { setName(''); setAdding(!adding) }}><Icon name="plus" /></button>
    </div>
    {adding && <form className="ats-create" onKeyDown={e => {
      e.stopPropagation()
      if (e.key === 'Escape') setAdding(false)
    }} onSubmit={e => {
      e.preventDefault()
      if (!name.trim() || duplicate) return
      create(crypto.randomUUID(), name.trim())
      setAdding(false)
    }}>
      <input autoFocus aria-label="项目名称" placeholder="项目名称" maxLength={60} value={name} onChange={e => setName(e.target.value)} />
      <small>{duplicate ? '项目名已存在' : '仅分组任务，不访问磁盘目录'}</small>
      <button type="button" onClick={() => setAdding(false)}>取消</button>
      <button type="submit" disabled={!name.trim() || duplicate}>创建</button>
    </form>}
    <div className="ats-tree">
      {data.projects.map(project => {
        const expanded = !closed.includes(project.id)
        const tasks = data.tasks.filter(t => t.project === project.id)
        return <div key={project.id}>
          <div className="ats-project">
            <button className="ats-n" aria-expanded={expanded} onClick={() => setClosed(expanded
              ? [...closed, project.id] : closed.filter(id => id !== project.id))}>
              <Icon name={expanded ? 'fopen' : 'folder'} /><span className="truncate">{project.name}</span>
              <Icon name={expanded ? 'down' : 'right'} />
            </button>
            <button className="ats-icon" aria-label={`在${project.name}新建任务`} onClick={() => {
              setClosed(closed.filter(id => id !== project.id))
              create(project.id)
            }}><Icon name="plus" /></button>
          </div>
          {expanded && <div className="ats-pages">
            {tasks.map(task => <button key={task.id} title={taskTitle(task)} aria-current={data.active === task.id ? 'page' : undefined}
              onClick={() => select(task.id)}>
              {data.active === task.id && <span />}<div className="truncate">{taskTitle(task)}</div>
              {task.turns.at(-1)?.status === 'running' ? <small>回复中</small> : task.draft && <small>草稿</small>}
            </button>)}
          </div>}
        </div>
      })}
    </div>
  </>
}
