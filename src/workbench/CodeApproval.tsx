import { useEffect, useRef, useState } from 'react'
import type { CodeApproval, CodeDiff, Decision } from './runtime/contracts'
import { Icon } from './Icon'
import './codeWorkspace.css'

// Keep invisible formatting characters visible in patches and terminal text.
export const displayedText = (text: string) => text.replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu,
  c => `⟨U+${c.charCodeAt(0).toString(16).toUpperCase()}⟩`)

export function commandText({ program, args, hostAction, cwd }: { cwd?: string; program: string; args: string[]; hostAction?: string }) {
  const actual = !hostAction && args[0] === '--test' ? ['--test', '--test-isolation=none', ...args.slice(1)] : args
  return (cwd ? "[" + cwd + "] " : "") + [program, ...actual.map(a => /^[\w./=-]+$/.test(a) ? a : JSON.stringify(a))].join(' ')
}

export function Counts({ change }: { change: CodeDiff }) {
  return <span className="ats-diff-counts">
    {change.added === null ? '超出限制' : <><b>+{change.added}</b><b>−{change.removed}</b></>}
  </span>
}

export function DiffLines({ change }: { change: CodeDiff }) {
  return <>
    {change.diff && <pre className="ats-patch" dir="ltr" tabIndex={0}>{displayedText(change.diff).split('\n').map((line, i) =>
      <span key={i} data-sign={line[0]}>{line.replaceAll('\r', '␍')}{'\n'}</span>)}</pre>}
    {change.truncated ? <p className="ats-code-warn">差异过大，未能完整显示，请在本机核对。</p> :
      !change.diff && <p>没有可显示的文本差异，请检查文件类型和权限。</p>}
  </>
}

export function ApprovalDialog({ session, task, action, stop, step }: {
  session: string; task: string; action: CodeApproval; stop: () => void; step?: string
}) {
  const modal = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const count = () => Math.max(0, Math.ceil((action.expires - Date.now()) / 1000))
  const [seconds, setSeconds] = useState(count)
  const sent = useRef(false)
  const purpose = action.kind === 'edit' ? (action.created ? '在项目中新建文件' : '按下方差异修改项目文件') :
    action.args[0] === '--test' ? '运行项目测试' : action.args[0] === '--check' ? '检查脚本语法' : '运行项目脚本'
  useEffect(() => {
    const node = modal.current!
    node.showModal()
    node.querySelector('h2')?.focus()
    const timer = setInterval(() => setSeconds(count()), 250)
    return () => { clearInterval(timer); node.close() }
  }, [action.approvalId])
  async function decide(decision: Decision['decision']) {
    if (sent.current || (decision === 'accept' && !count())) return
    sent.current = true
    setBusy(true)
    try {
      const { runId, approvalId } = action
      if (!await window.workbench!.codeDecision(session, task, { runId, approvalId, decision })) {
        setMessage('此请求已经失效，请停止任务后核对结果。')
      }
    } catch {
      setMessage('没有收到确认结果，请停止任务并核对本机变更。')
    }
  }
  return <dialog ref={modal} className="ats-approval" aria-labelledby="ats-approval-title"
    onKeyDown={event => event.stopPropagation()} onCancel={event => { event.preventDefault(); void decide('decline') }}>
    <header>
      <i><Icon name={action.kind === 'edit' ? 'diff' : 'term'} /></i>
      <div>
        <h2 id="ats-approval-title" tabIndex={-1}>{action.kind === 'command' ? '确认运行命令' : action.created ? '确认新建文件' : '确认修改文件'}</h2>
        <small>项目 <bdi>{displayedText(action.label)}</bdi> · 仅限这次操作</small>
      </div>
      <span>{seconds > 0 ? `${seconds} 秒内有效` : '已过期'}</span>
    </header>
    <div className="ats-approval-body">
      <p className="ats-approval-step"><strong>{step ? '模型当前计划' : '这一步将'}</strong>
        <bdi>{step ? displayedText(step) : purpose}</bdi></p>
      {action.kind === 'edit' ? <>
        <div className="ats-code-row"><Icon name="file" /><bdi>{action.path}</bdi><Counts change={action} /></div>
        <DiffLines change={action} />
        <p>允许后会写入所选项目。如果文件已变化，工作台会停止这次写入。可在「变更」中审阅和撤销。</p>
      </> : <>
        <pre className="ats-command-line" dir="ltr">{displayedText(commandText(action))}</pre>
        {action.hostAction ? <p className="ats-code-warn">本机真实项目中曾执行相同命令
          {action.prior && '（' + new Date(action.prior.at).toLocaleString() + '）'}
          {action.prior?.status === 'failed' ? '，退出码 ' + action.prior.exitCode : '，结果尚未确认'}。
          上次可能已写入文件或产生费用。请先核实，再决定是否重新执行。</p> : <>
        <p>将在 Windows 隔离环境的项目副本里执行代码。复制 {action.files} 个文件
          {action.skipped ? `，另跳过 ${action.skipped} 个不可读文件` : ''}，限时 {action.timeoutMs / 1000} 秒。</p>
        <p>副本排除隐藏文件、链接、node_modules 和部分敏感文件。无网络授权，不写回原目录。
          {action.args[0] === '--test' && '测试文件在同一个进程内运行。'}仅运行你信任的项目。</p>
        <small>固定 Node 参数 <code dir="ltr">--preserve-symlinks --preserve-symlinks-main</code>，输出上限 64 KiB。</small></>}
      </>}
      {action.local ? <p>本机手动操作，不向模型发送文件或输出，不产生模型费用。</p>
        : <p>模型将收到操作结果{action.kind === 'command' ? '和命令输出' : ''}。拒绝后模型可继续分析。
          后续请求价格未知，请以本站账单为准。</p>}
      {message && <p role="alert">{message}</p>}
    </div>
    <footer>
      <button onClick={stop}>{action.local ? '停止本机操作' : '停止任务'}</button>
      <button disabled={busy} onClick={() => void decide('decline')}>拒绝</button>
      <button className="ats-code-primary" disabled={busy || !seconds} onClick={() => void decide('accept')}>允许本次</button>
    </footer>
  </dialog>
}
