import { useCallback, useEffect, useRef, useState } from 'react'
import type { CodeChange, CodeCommand, CodeDiff, CodeGrant, CodeReview, GitChange, SelectedProject, TaskProgress } from './runtime/contracts'
import { Icon } from './Icon'
import { commandText, Counts, DiffLines, displayedText } from './CodeApproval'
import { CodeBrowser } from './CodeBrowser'
import { LocalTerminal, type ManualCode } from './LocalCode'

export type CodeScope = SelectedProject & { session: string; task: string }
const repairIntro = '请查看项目目录、测试和已有 Git 改动。先解释计划，再运行 node --test'
export const repairTemplate = repairIntro + '，定位失败原因并做最小修复。用原命令复测，核对实际差异和退出码，保留我已有的修改。'

// Drafts survive reloads. Capabilities and grants are intentionally transient.
export function allowRepair(prompt: string, scope?: CodeScope, grant?: CodeGrant) {
  return !prompt.includes(repairIntro) || Boolean(scope?.terminal && scope.writable &&
    grant?.access === 'edit' && grant.selection === scope.selection)
}

type ReviewState = { selection: string; data?: CodeReview; busy?: boolean; error?: string }
const timestamp = (at: number) => new Date(at).toLocaleString('zh-CN', { hour12: false })

export function useCodeReview(scope: CodeScope | undefined, progress: TaskProgress | null, running: boolean) {
  const [snapshot, setSnapshot] = useState<ReviewState>()
  const { session, task, selection } = scope ?? {}
  const serial = useRef(0)
  const activeSelection = useRef(selection)
  activeSelection.current = selection
  const refresh = useCallback(async () => {
    if (!session || !task || !selection || activeSelection.current !== selection) return
    const ticket = ++serial.current
    setSnapshot(old => ({ selection, busy: true, data: old?.selection === selection ? old.data : undefined }))
    try {
      const data = await window.workbench!.codeView(session, task, { selection, kind: 'review' })
      if (ticket === serial.current) setSnapshot({ selection, data })
    } catch (reason) {
      if (ticket === serial.current) setSnapshot({ selection, error: String(reason).endsWith('PROJECT_UNAVAILABLE')
        ? '项目目录已失效，请重新选择。' : '未能读取变更和终端记录，请刷新或重新选择目录。' })
    }
  }, [session, task, selection])
  // Reload once after each operation, never once per output chunk or token.
  const completed = progress?.code ? progress.activity.filter(a => a.name === 'edit_file' || a.name === 'run_command' || a.name === 'project_command' || a.name === 'workspace_command').length : 0
  const runState = progress?.code ? `${progress.id}/${running}/${completed}` : ''
  useEffect(() => {
    if (!selection) { setSnapshot(undefined); return }
    const timer = setTimeout(() => void refresh(), 120)
    return () => { serial.current++; clearTimeout(timer) }
  }, [refresh, selection, runState])
  return { ...(snapshot?.selection === selection ? snapshot : undefined), refresh }
}
type Shared = {
  scope: CodeScope
  review: ReturnType<typeof useCodeReview>
  progress: TaskProgress | null
  running: boolean
  manual?: ManualCode
}

const states = { ready: '可撤销', undone: '已撤销', conflict: '冲突 · 保留现有文件', unknown: '结果未确认' }
const gitLabels = { staged: '已暂存', unstaged: '未暂存', untracked: '未跟踪' } as const
const fileLabels = { A: '新增', D: '删除', M: '修改', '?': '新增' }
function StoredPatch({ scope, id }: { scope: CodeScope; id: string }) {
  const [detail, setDetail] = useState<CodeDiff | null>()
  const { session, task, selection } = scope
  useEffect(() => {
    let active = true
    window.workbench!.codeView(session, task, { selection, kind: 'change', id }).then(
      data => { if (active) setDetail(data) }, () => { if (active) setDetail(null) })
    return () => { active = false }
  }, [session, task, selection, id])
  if (detail === null) return <p role="alert">无法读取这份修改，请刷新变更后重试。</p>
  return detail ? <DiffLines change={detail} /> : <p role="status">正在加载本机差异…</p>
}

function PatchCard({ item, expanded = false, scope }: { item: CodeChange | GitChange; expanded?: boolean; scope?: CodeScope }) {
  const [open, setOpen] = useState(expanded)
  return <details className="ats-diff-card" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>
      <Icon name="right" />
      <small>{'kind' in item ? fileLabels[item.status] : item.created ? '新建' : '修改'}</small>
      <bdi>{item.path}</bdi>
      {'kind' in item && item.eolInferred && <small>推断换行</small>}
      <Counts change={item} />
    </summary>
    {open && 'kind' in item && item.eolInferred && <p className="ats-code-warn">
      未确认 Git 的换行规则。下方按 CRLF 转 LF 显示，计入换行变化时为 +{item.rawAdded} −{item.rawRemoved}。
    </p>}
    {open && (scope && 'deferred' in item && item.deferred
      ? <StoredPatch scope={scope} id={item.id} /> : <DiffLines change={item} />)}
  </details>
}

function GitReview({ git }: Pick<CodeReview, 'git'>) {
  return <section aria-label="Git 差异">
    <h3><Icon name="branch" />Git 差异 <small>只读 · 含项目原有改动</small></h3>
    {git.status === 'ready' ? <>
      {!git.changes.length && <p>没有可显示的 Git 差异。</p>}
      {(Object.keys(gitLabels) as (keyof typeof gitLabels)[]).map(kind => {
        const items = git.changes.filter(c => c.kind === kind)
        return items.length > 0 && <div key={kind}>
          <div className="ats-code-row"><strong>{gitLabels[kind]} · {items.length}</strong></div>
          {items.map(item => <PatchCard key={item.path} item={item} />)}
        </div>
      })}
      {(git.skipped > 0 || git.truncated) && <p>过滤或跳过 {git.skipped} 项。{git.truncated && '仅显示部分差异。'}</p>}
    </> : <p>{git.status === 'none' ? '所选目录没有 Git 仓库，仍能查看和撤销工作台修改。' :
      'Git 审阅不可用。请选择标准 Git 仓库根目录，并检查本机是否已安装 Git。'}</p>}
  </section>
}

export function CodeWorkspace({ scope, review, progress, running, timeline, reviewNonce = 0, manual }: Shared & {
  timeline?: TaskProgress[]; reviewNonce?: number
}) {
  const [browsing, setBrowsing] = useState<number>()
  const files = browsing === reviewNonce
  const [restoring, setRestoring] = useState(false)
  const [notice, setNotice] = useState('')
  const [warning, setWarning] = useState('')
  const groups = new Map<string, CodeChange[]>()
  for (const item of review.data?.changes ?? []) {
    const group = groups.get(item.runId) ?? []
    group.push(item)
    groups.set(item.runId, group)
  }
  const blocked = running || manual?.busy || restoring || review.busy || !scope.writable
  async function undo(runId: string, changes: CodeChange[]) {
    if (blocked || !changes.length) return
    setRestoring(true)
    setNotice('')
    setWarning('')
    try {
      const result = await window.workbench!.undoCode(scope.session, scope.task,
        { selection: scope.selection, runId, ids: changes.map(c => c.id) })
      const undone = result.filter(c => c.status === 'undone')
      setNotice(!result.length ? '已取消撤销或确认已过期。' : `已撤销 ${undone.length} 个文件的改动。`)
      const rest = result.filter(c => c.status !== 'undone')
      if (rest.length) setWarning(rest.map(c => `${c.path}（${c.status === 'conflict' ? '冲突，已保留' :
        c.status === 'unavailable' ? '无法启用 NTFS 文件事务或系统编译器，未撤销' :
        c.status === 'skipped' ? '未执行' : '结果未确认，请核对文件'}）`).join('、'))
    } catch {
      setWarning('未能确认撤销结果。请重新核对文件和冲突状态。')
    } finally { await review.refresh(); setRestoring(false) }
  }
  return <div className="ats-code-workspace">
    <div className="ats-code-row ats-code-tabs">
      <button aria-pressed={!files} onClick={() => { setBrowsing(undefined); void review.refresh() }}><Icon name="diff" />审阅变更</button>
      <button aria-pressed={files} onClick={() => setBrowsing(reviewNonce)}><Icon name="folder" />浏览文件</button>
      {!files && <button aria-label="刷新变更" title="刷新变更" disabled={review.busy || restoring}
        onClick={() => { setNotice(''); setWarning(''); void review.refresh() }}><Icon name="refresh" /></button>}
    </div>
    {files ? <CodeBrowser {...scope} revision={review.data?.changes.map(c => c.id + c.status).join()}
      manual={scope.writable ? manual : undefined} blocked={blocked} /> : <>
      {review.error && <p role="alert">{review.error}</p>}
      {review.busy && !review.data && <p role="status">正在核对本机变更…</p>}
      <section aria-label="工作台修改" aria-busy={!!review.busy}>
        <h3><Icon name="code" />工作台修改 <small>当前任务 · 仅本机</small></h3>
        {notice && <p role="status">{notice}</p>}
        {warning && <p role="alert">{warning}</p>}
        {review.data && !groups.size && <p>暂无工作台修改。{scope.writable && '可在「浏览文件」中编辑，也可以在输入框左下角选择智能体的审批方式。'}</p>}
        {Array.from(groups).map(([id, items], index) => {
          const current = (progress?.codeGroup ?? progress?.id) === id
          const row = current ? progress : timeline?.find(t => (t.codeGroup ?? t.id) === id)
          const available = items.filter(c => c.status === 'ready')
          const ready = available.slice(0, 32)
          return <div key={id} className="ats-change-group">
            <div className="ats-code-row">
              <strong>{items[0].local ? '本机手动编辑' : current ? '本轮' : row ? `第 ${row.turn} 轮` : '历史执行'} · {items.length} 项</strong>
              <small>{timestamp(items[0].at)}</small>
              {items.length > 1 && ready.length > 0 && <button disabled={blocked}
                onClick={() => void undo(id, ready)}>{available.length > 32 ? '撤销此轮最近 32 项' : `撤销此轮可撤销项（${ready.length}）`}</button>}
            </div>
            {items.map(item => <div key={item.id}>
              <PatchCard item={item} scope={scope} expanded={!index && item === items[0]} />
              <div className="ats-code-row ats-change-meta">
                <span data-state={item.status}>{states[item.status]}</span>
                {item.status === 'ready' && <button disabled={blocked} aria-label={`撤销 ${item.path}`}
                  onClick={() => void undo(id, [item])}>撤销此文件</button>}
              </div>
            </div>)}
          </div>
        })}
        {!!groups.size && <p>只撤销版本仍然匹配的工作台修改。遇到冲突会保留当前内容，不操作 Git 暂存区。</p>}
        {review.data?.truncated && <p>当前仅展示最近部分记录，请核对实际文件。</p>}
        {review.data?.spaceLow && <p className="ats-code-warn">当前任务的编程记录已接近 64 MiB。请先核对改动，在本项目新建任务后继续。</p>}
      </section>
      {review.data && <GitReview git={review.data.git} />}
    </>}
  </div>
}

function Command({ item, first, stop }: {
  item: CodeCommand | NonNullable<TaskProgress['liveCommand']>; first: boolean; stop: () => void
}) {
  const [copied, setCopied] = useState('')
  const line = item.hostAction === 'stop' ? '停止服务' : item.hostAction === 'status' ? '查询服务' :
    commandText(item) + (item.hostAction === 'start' ? ' · 端口 ' + item.port : '')
  const live = !('status' in item)
  const status = live ? '执行中' : item.status === 'unknown' ? '结果未确认' : item.cancelled ? '已停止' :
    item.timedOut ? '超时' : item.hostAction && item.hostAction !== 'run' ? item.summary : item.exitCode == null ? '无退出码' : `退出码 ${item.exitCode}`
  const duration = live || item.durationMs === undefined ? '' : ` · ${item.durationMs} ms`
  const truncated = !live && item.truncated
  const ok = !live && (item.exitCode === 0 || (item.hostAction && item.hostAction !== 'run')) && !item.timedOut && !item.cancelled && !truncated &&
    !item.incomplete && !item.tests?.failed && !!item.summary
  const range = (!live && item.summary) || (item.hostAction ? '直接在项目目录执行' : item.files == null ? '未记录副本范围' :
    `复制 ${item.files} 个文件${item.skipped ? ` · 跳过 ${item.skipped} 个文件` : ''}`)
  const caution = !live && item.incomplete ? ' · 范围不完整' : ''
  const copy = async () => {
    const data = [`$ ${line}`, `${status}${duration}`, range,
      `stdout\n${item.stdout ?? ''}`, `stderr\n${item.stderr ?? ''}`].join('\n')
    try { await navigator.clipboard.writeText(displayedText(data)); setCopied('已复制') }
    catch { setCopied('复制失败，请手动选择') }
  }
  return <details className="ats-code-command" open={first || live} data-result={live ? 'running' : ok ? 'ok' : 'warn'}>
    <summary><Icon name="right" /><code dir="ltr">{line}</code><span>{status}{duration}{caution}</span></summary>
    <div className="ats-code-row"><small>{item.hostAction ? '智能体 · 本机终端' : item.local ? '本机手动运行' : '智能体'} · {timestamp(item.at)}</small>
      {live && <button onClick={stop}>停止执行</button>}
      <button onClick={() => void copy()}><Icon name="copy" />{copied || '复制日志'}</button>
    </div>
    <p className={caution || item.skipped ? 'ats-code-warn' : undefined}>{range}</p>
    {truncated && !item.summary && <p className="ats-code-warn">输出超过限制，已截断。</p>}
    {(['stdout', 'stderr'] as const).map(key => item[key] && <div key={key}>
      <small>{key === 'stdout' ? '标准输出' : '标准错误'} · {key}</small>
      <pre className="ats-console" data-stream={key} tabIndex={0} dir="ltr">{displayedText(item[key])}</pre>
    </div>)}
    {!item.stdout && !item.stderr && <p>{live ? '等待进程输出…' : '没有记录到输出。'}</p>}
  </details>
}

function HostConsole({ scope, token }: { scope: CodeScope; token: string }) {
  const [line, setLine] = useState('')
  const [state, setState] = useState({ running: false, stdout: '', stderr: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const seq = useRef(0)
  const output = useRef<HTMLPreElement>(null)
  const { session, task } = scope
  const update = useCallback(async (action: 'open' | 'close' | 'read' | 'input', text = '') => {
    const id = ++seq.current
    if (action !== 'read') setBusy(true)
    try {
      const data = await window.workbench!.projectService(session, task,
        action === 'input' ? { action, token, line: text } : { action, token })
      if (id !== seq.current) return
      setState(data)
      setError(false)
      if (action === 'input') setLine('')
    } catch { if (id === seq.current) setError(true) }
    finally { if (action !== 'read') setBusy(false) }
  }, [session, task, token])
  useEffect(() => { void update('read') }, [update])
  useEffect(() => {
    if (busy || !state.running) return
    const timer = setTimeout(() => void update('read'), 850)
    return () => clearTimeout(timer)
  }, [busy, state, update, error])
  useEffect(() => {
    if (output.current) output.current.scrollTop = output.current.scrollHeight
  }, [state.stdout, state.stderr])
  return <div>
    <div className="ats-code-row"><strong>本机 CMD</strong>
      <button disabled={busy} onClick={() => void update(state.running ? 'close' : 'open')}>
        {state.running ? '停止终端' : '打开交互终端'}</button></div>
    {error && <small role="alert">操作失败，请检查授权和输入。请勿输入密钥。</small>}
    {(state.running || state.stdout || state.stderr) && <pre ref={output} className="ats-console">{displayedText(state.stdout + '\n' + state.stderr)}</pre>}
    {state.running && <form className="ats-code-row" onSubmit={e => { e.preventDefault(); if (line && !busy) void update('input', line) }}>
      <input aria-label="本机命令" autoComplete="off" spellCheck={false} style={{ minWidth: 0, flex: 1 }}
        value={line} maxLength={1024} readOnly={busy} onChange={e => setLine(e.target.value)} placeholder="输入命令或答复，勿输入密钥" />
      <button disabled={!line || busy}>发送到终端</button>
    </form>}
  </div>
}

function ProjectService({ scope, token }: { scope: CodeScope; token: string }) {
  const [service, setService] = useState<{ port: number; running: boolean; stdout: string; stderr: string }>()
  const [error, setError] = useState(false)
  const [stopping, setStopping] = useState(false)
  const { session, task } = scope
  useEffect(() => {
    let current = true
    let timer: ReturnType<typeof setTimeout>
    async function update() {
      try {
        const result = await window.workbench!.projectService(session, task, { token, action: stopping ? 'stop' : 'status' })
        if (current) { setService(result); setError(false) }
      } catch { if (current) setError(true) }
      if (current) {
        if (stopping) setStopping(false)
        else timer = setTimeout(update, 2000)
      }
    }
    void update()
    return () => { current = false; clearTimeout(timer) }
  }, [session, task, token, stopping])
  return <div>
    <p>允许 PowerShell、CMD、npm、pnpm、Yarn 与 Git。命令修改不纳入文件撤销。</p>
    {error ? <p role="alert">无法读取服务状态，请检查授权。</p> : service?.running ?
      <div className="ats-code-row"><code>http://127.0.0.1:{service.port}</code>
        <button disabled={stopping} onClick={() => setStopping(true)}>停止项目服务</button></div>
      : <small>{service ? '没有运行中的项目服务' : '正在读取项目服务'}</small>}
    {service && (service.stdout || service.stderr) && <details><summary>服务日志</summary>
      <pre className="ats-console">{displayedText(service.stdout + '\n' + service.stderr)}</pre></details>}
  </div>
}

export function CodeTerminal({ scope, review, progress, running, stop, draft, manual, hostToken }: Shared & {
  stop: () => void; draft?: () => void; hostToken?: string
}) {
  const live = running ? progress?.liveCommand : manual?.progress?.liveCommand
  const logs = review.data?.commands.filter(c => c.id !== live?.id) ?? []
  return <section className="ats-code-workspace ats-code-terminal" aria-label="项目终端">
    <h3><Icon name="term" />项目终端 <small><bdi>{displayedText(scope.label)}</bdi> · {hostToken ? '本机终端' : '隔离副本'}</small>
      <button aria-label="刷新终端" disabled={review.busy} onClick={() => void review.refresh()}><Icon name="refresh" /></button></h3>
    {hostToken && <><ProjectService token={hostToken} scope={scope} /><HostConsole key={hostToken} token={hostToken} scope={scope} /></>}
    <p>{scope.terminal ? '下方手动操作在隔离副本中运行 Node 脚本、语法检查和测试。每次需确认，副本不含依赖目录，不回写项目。'
      : '当前环境不能启动 Windows 隔离终端。'}</p>
    {manual && scope.terminal && <LocalTerminal manual={manual} disabled={running} />}
    {draft && !running && !manual?.busy && scope.writable && scope.terminal && <>
      <button className="ats-code-template" onClick={draft}><Icon name="plus" />填入测试修复任务</button>
      <p>仅填入草稿。发送前请选择支持工具的模型，并在输入框左下角选择编程审批方式。</p>
    </>}
    {review.error && <p role="alert">{review.error}</p>}
    {live && <Command key={live.id} item={live} first stop={live.local && manual ? manual.stop : stop} />}
    {logs.map((item, index) => <Command key={item.id} item={item} first={!live && index === 0} stop={stop} />)}
    {!live && !logs.length && !review.error && <p>{review.busy ? '正在读取记录…' : '当前任务在此目录还没有命令记录。'}</p>}
    {review.data?.truncated && <p>仅保留最近部分记录供查看。</p>}
  </section>
}
