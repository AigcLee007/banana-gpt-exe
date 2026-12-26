import { uncertainImage } from './approval'
import { useEffect, useRef, useState } from 'react'
import { belongsToProjectVideo, pauseProjectVideo, resumeProjectVideo, useVideoStore } from '../../videoStore'
import type { WorkspaceData } from '../runtime/contracts'
import type { Identity } from './CreativePlan'
import { imageHistory, imageKey } from './imageHistory'
import { ImageQueue, useJobs } from './queue'

type Props = {
  identity: Identity
  data: WorkspaceData
  queue: ImageQueue
  navigate: (mode?: 'image' | 'video', id?: string) => void
  stop: () => void
  select: (id: string) => void
}
const labels = {
  canceled: '已取消',
  interrupted: '中断',
  done: '已完成',
  running: '进行中',
  queued: '排队中',
  pending: '待重新确认',
  cancelled: '已取消',
  error: '失败',
  failed: '失败',
}
export function TaskCenter({ identity, data, queue, navigate, stop, select }: Props) {
  const { owner, project, task } = identity
  const jobs = useJobs(queue)
  const available = new Set(data.projects.filter((p) => !p.archived).map((p) => p.id))
  const liveTasks = new Set(
    data.tasks
      .filter((t) => !t.archived && available.has(t.project))
      .map((t) => JSON.stringify([t.project, t.id])),
  )
  const activeProjects = JSON.stringify([...liveTasks])
  const allVideos = useVideoStore((s) => s.tasks)
  const videos = allVideos.filter((row) => belongsToProjectVideo(row, owner, project))
  const background = allVideos.filter(
    (row) =>
      row.workbench &&
      row.workbench.project !== project &&
      liveTasks.has(JSON.stringify([row.workbench.project, row.workbench.task])) &&
      belongsToProjectVideo(row, owner, row.workbench.project) &&
      ['running', 'queued'].includes(row.status),
  )
  const dialog = useRef<HTMLDialogElement>(null)
  const [error, warn] = useState('')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState('全部')
  const [balance, setBalance] = useState('查询余额')
  const [limit, more] = useState(25)
  const threads = data.tasks.filter((t) => !t.archived && t.project === project && t.turns.length)
  const count =
    jobs.rows.length +
    background.length +
    videos.filter((v) => ['running', 'queued'].includes(v.status)).length +
    threads.filter((t) => t.turns.at(-1)?.status === 'running').length
  useEffect(() => {
    let live = true
    void useVideoStore
      .getState()
      .loadTasks()
      .then(() => {
        if (live)
          for (const row of useVideoStore.getState().tasks) {
            const target = row.workbench
            if (
              target &&
              liveTasks.has(JSON.stringify([target.project, target.task])) &&
              belongsToProjectVideo(row, owner, target.project)
            )
              resumeProjectVideo(row.id, owner, target.project)
          }
      })
      .catch(() => warn('视频记录读取失败，可重新打开视频页。'))
    const reconnect = () => {
      for (const row of useVideoStore.getState().tasks) {
        const target=row.workbench
        if (target && !row.queryPaused && !row.processing && row.remoteTaskId &&
            liveTasks.has(JSON.stringify([target.project,target.task])) &&
            belongsToProjectVideo(row,owner,target.project)) resumeProjectVideo(row.id,owner,target.project,true)
      }
    }
    window.addEventListener('online',reconnect)
    return () => {
      window.removeEventListener('online',reconnect)
      live = false
    }
  }, [owner, project, activeProjects])
  async function checkBalance() {
    setBalance('正在查询…')
    try {
      const result = await window.workbench!.queryBalance()
      setBalance(`剩余 ${result.remaining.toLocaleString('zh-CN')} 积分`)
    } catch {
      setBalance('查询失败，重试')
    }
  }
  function images() {
    try {
      return imageHistory(imageKey(identity))
    } catch {
      return null
    }
  }
  const history = open ? images() : []
  function close() {
    dialog.current?.close()
  }
  const items = !open
    ? []
    : [
        ...(history ?? [])
          .filter((i) => !jobs.rows.some((j) => j.run === i.id))
          .map((i) => ({
            type: '图片',
            key: i.id,
            date: i.createdAt ?? 0,
            prompt: i.prompt,
            label: `${i.model} · ${i.remote?'可查原任务':uncertainImage(i)?'提交待核对':labels[i.status]} ${i.completed}/${i.count}`,
            action: (
              <button
                onClick={() => {
                  close()
                  navigate('image', i.id)
                }}
              >
                查看图片
              </button>
            ),
          })),
        ...videos.map((v) => ({
          type: '视频',
          key: v.id,
          date: v.createdAt,
          prompt: v.prompt,
          label: `${v.model} · ${v.submissionUncertain?'提交待核对':v.receiptUnsaved?'回执待保存':v.queryPaused ? '暂停查询' : labels[v.status]} ${v.progress != null ? v.progress + '%' : ''}`,
          action: (
            <>
              {v.remoteTaskId && ['running', 'queued'].includes(v.status) && !v.processing && (
                <button
                  onClick={() => {
                    if (v.queryPaused) resumeProjectVideo(v.id, owner, project, true)
                    else void pauseProjectVideo(v.id, owner, project).catch(() => warn('暂停查询失败'))
                  }}
                >
                  {v.queryPaused ? '继续查询' : '暂停查询'}
                </button>
              )}
              <button
                onClick={() => {
                  close()
                  navigate('video', v.id)
                }}
              >
                查看视频
              </button>
            </>
          ),
        })),
        ...threads.map((t) => ({
          type: '对话',
          key: t.id,
          date: t.opened ?? 0,
          prompt: t.turns.at(-1)!.prompt,
          label: `${t.turns.length} 轮 · ${labels[t.turns.at(-1)!.status]}`,
          action: (
            <>
              {t.id === task && t.turns.at(-1)?.status === 'running' && <button onClick={stop}>停止回复</button>}
              <button
                onClick={() => {
                  close()
                  navigate()
                  if (t.id !== task) select(t.id)
                }}
              >
                打开对话
              </button>
            </>
          ),
        })),
      ]
        .filter(
          (row) =>
            (filter === '全部' || filter === row.type) &&
            (row.prompt + row.label).toLowerCase().includes(query.trim().toLowerCase()),
        )
        .sort((a, b) => b.date - a.date)
  return (
    <>
      <button
        className="wb-launch"
        aria-label="任务中心"
        onClick={() => {
          setOpen(true)
          dialog.current?.showModal()
        }}
      >
        任务中心{count > 0 && <b>{count}</b>}
      </button>
      <dialog className="wb-sheet" aria-label="任务中心" ref={dialog} onClose={() => setOpen(false)}>
        <header>
          <strong>任务中心</strong>
          <small>
            {data.projects.find((p) => p.id === project)?.name} · {count} 项进行中
          </small>
          <button disabled={balance === '正在查询…'} onClick={checkBalance}>
            {balance}
          </button>
          <button onClick={close}>关闭任务中心</button>
        </header>
        {error && <p role="alert">{error}</p>}
        {background.map((row) => {
          const target = row.workbench!
          return (
            <article key={row.id}>
              <strong>{data.projects.find((p) => p.id === target.project)?.name} · 视频</strong>
              <small>
                {' '}
                {row.model} · {row.queryPaused ? '已暂停查询' : labels[row.status]} {row.progress ?? 0}%
              </small>
              <p>{row.prompt.slice(0, 180)}</p>
              {row.remoteTaskId && !row.processing && (
                <button
                  onClick={() =>
                    row.queryPaused
                      ? resumeProjectVideo(row.id, owner, target.project, true)
                      : void pauseProjectVideo(row.id, owner, target.project).catch(() => warn('暂停查询失败'))
                  }
                >
                  {row.queryPaused ? '继续查询' : '暂停查询'}
                </button>
              )}
              <button
                onClick={() => {
                  close()
                  navigate()
                  select(target.task)
                }}
              >
                打开所属任务
              </button>
            </article>
          )
        })}
        {jobs.rows.length > 0 && (
          <>
            <div className="wb-tools">
              <strong>图片队列 · {jobs.rows.length}/8</strong>
              <label>
                并发项目{' '}
                <select value={jobs.concurrency} onChange={(e) => queue.parallel(Number(e.target.value))}>
                  <option value={1}>1</option>
                  <option value={2}>2</option>
                </select>
              </label>
              <button onClick={() => queue.pause(!jobs.paused)}>
                {jobs.paused ? '继续队列' : '暂停后续任务'}
              </button>
            </div>
            <p>跨项目后台执行，同一项目依次提交。更换账户或退出后需重新确认。已提交的请求仍可能计费。</p>
            {jobs.rows.map((j, i) => (
              <article key={j.id}>
                <small>
                  {data.projects.find((p) => p.id === j.project)?.name} ·{' '}
                  {j.started ? '生成中' : jobs.paused ? '已暂停' : '等待提交'} · {j.model} · 已完成{' '}
                  {j.completed ?? 0}/{j.count} 张
                </small>
                <p>{j.prompt}</p>
                {j.task && j.task !== task && (
                  <button
                    onClick={() => {
                      close()
                      navigate()
                      select(j.task!)
                    }}
                  >
                    打开所属任务
                  </button>
                )}
                {!j.started && i > 0 && !jobs.rows[i - 1].started && (
                  <button onClick={() => queue.advance(j.id)}>前移</button>
                )}
                <button onClick={() => queue.cancel(j.id)}>{j.started ? '取消本次生成' : '移出队列'}</button>
              </article>
            ))}
          </>
        )}
        <div className="wb-tools">
          {['全部', '图片', '视频', '对话'].map((t) => (
            <button key={t} aria-pressed={filter === t} onClick={() => setFilter(t)}>
              {t}
            </button>
          ))}
          <input
            type="search"
            aria-label="查找任务"
            placeholder="提示词、模型或状态"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {history === null && <p role="alert">图片历史暂不可读。</p>}
        {items.slice(0, limit).map((row) => (
          <article key={row.type + row.key}>
            <strong>{row.type}</strong>
            <small>
              {' '}
              · {row.label}　{row.date ? new Date(row.date).toLocaleString() : ''}
            </small>
            <p>{row.prompt.slice(0, 180)}</p>
            {row.action}
          </article>
        ))}
        {!items.length && !jobs.rows.length && <p>当前项目没有符合条件的记录。</p>}
        {items.length > limit && <button onClick={() => more(limit + 25)}>显示更多任务</button>}
      </dialog>
    </>
  )
}
