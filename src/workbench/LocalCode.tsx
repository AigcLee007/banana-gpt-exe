import { useEffect, useRef, useState } from 'react'
import { beginDesktopWork } from '../lib/desktopWorkActivity'
import type { CodeFile, LocalAction, LocalProgress, LocalResult } from './runtime/contracts'
import type { CodeScope } from './CodeWorkspace'
import { Icon } from './Icon'

type State = { selection: string; kind: LocalAction['kind']; busy: boolean; progress?: LocalProgress; result?: LocalResult }
const failure = (detail: string) => ({ failed: true, detail })
function localError(reason: unknown) {
  const messages: Record<string, string> = {
    PROJECT_UNAVAILABLE: '项目目录已失效，请重新选择。',
    CODE_WRITE_UNKNOWN: '未能确认写入结果，请先核对项目文件，切勿重复提交。',
    CODE_WRITE_CONFLICT: '文件已变化，请复制需要保留的内容，重新打开文件核对。',
    CODE_LOCAL_EDIT: '仅能完整编辑一页以内、换行一致的 UTF-8 文件。',
    CODE_FILE_UNAVAILABLE: '无法读取文件，请检查相对路径、文件大小和内容。',
    TASK_CHANGED: '当前任务正在处理其他操作，请稍后再试。',
    CHECKPOINT_FAILED: '未能保存执行记录，请检查剩余空间并核对本机文件。',
    WORKBENCH_DENIED: '请检查项目相对路径。脚本和测试请填写 .js、.ts 或相应的模块文件。',
    AGENT_CANCELLED: '已停止本机操作，请核对文件和终端记录。',
  }
  const key = String(reason).match(/[A-Z_]+$/)?.[0]
  return failure(key && messages[key] || '无法确认本机操作结果，请核对变更和终端记录。')
}

export function useLocalCode(scope: CodeScope | undefined, refresh: () => Promise<void>) {
  const [state, setState] = useState<State>()
  const current = useRef<{ selection: string; stop: () => void } | undefined>(undefined)
  const selection = scope?.selection
  useEffect(() => {
    setState(undefined)
    return () => {
      if (current.current && current.current.selection === selection) {
        current.current.stop()
        current.current = undefined
      }
    }
  }, [selection])
  async function run(action: LocalAction): Promise<LocalResult> {
    if (!scope || current.current) return failure('请先选择目录，等待当前操作完成。')
    const { session, task, selection } = scope
    const bridge = window.workbench!
    const request = { localId: crypto.randomUUID(), selection }
    const operation = { selection, stop() {
      void bridge.stopLocalCode(session, task, request).catch(() => {})
    } }
    current.current = operation
    const initial = { selection, kind: action.kind, busy: true }
    setState(initial)
    const finish = beginDesktopWork()
    try {
      let result: LocalResult
      try {
        result = await bridge.runLocalCode(session, task, { ...action, ...request }, progress => {
          if (current.current === operation) setState({ ...initial, progress })
        })
      } catch (reason) { result = localError(reason) }
      if (current.current !== operation) return failure('本次目录选择已失效。')
      setState({ ...initial, result, busy: false })
      current.current = undefined
      void refresh()
      return result
    } finally { finish() }
  }
  const active = state?.selection === selection ? state : undefined
  return { ...active, busy: Boolean(active?.busy), run, stop: () => current.current?.stop() }
}
export type ManualCode = ReturnType<typeof useLocalCode>

export function LocalTerminal({ manual, disabled }: { manual: ManualCode; disabled: boolean }) {
  const [kind, setKind] = useState<'test' | 'check' | 'script'>('test')
  const [path, setPath] = useState('')
  const unavailable = disabled || manual.busy
  const blocked = unavailable || (kind !== 'test' && !path.trim())
  const command = manual.kind && manual.kind !== 'edit' && manual.kind !== 'site'
  return <div className="ats-local-terminal">
    <form aria-label="本机运行 Node" onSubmit={event => {
      event.preventDefault()
      if (!blocked) void manual.run({ kind, path: path.trim() })
    }}>
      <select aria-label="本机命令" value={kind} disabled={unavailable}
        onChange={event => { setKind(event.target.value as typeof kind); setPath('') }}>
        <option value="test">node --test</option>
        <option value="check">node --check</option>
        <option value="script">node</option>
      </select>
      <input aria-label="命令目标文件" placeholder={kind === 'test' ? '留空运行全部测试' : '例如 src/main.js'}
        value={path} disabled={unavailable} spellCheck={false} autoComplete="off" maxLength={240}
        onChange={event => setPath(event.target.value)} />
      <button type="submit" className="ats-local-primary" disabled={blocked}><Icon name="play" />确认命令</button>
    </form>
    <p>本机手动运行，不请求模型。请使用项目内相对路径。</p>
    {command && manual.busy && !manual.progress?.liveCommand && <div className="ats-code-row">
      <small role="status">{manual.progress?.approval ? '等待你确认命令' : '正在准备隔离副本…'}</small>
      <button onClick={manual.stop}>取消运行</button>
    </div>}
    {command && manual.result && <p role="status" className={manual.result.failed ? 'ats-code-warn' : undefined}>
      {manual.result.detail}
    </p>}
  </div>
}

export function LocalEditor({ file, run, saved, close }: {
  file?: CodeFile; run: ManualCode['run']; saved: (path: string) => void; close: () => void
}) {
  const modal = useRef<HTMLDialogElement>(null)
  const original = file?.text.replace(/\r\n|\r/g, '\n') ?? ''
  const [text, setText] = useState(original)
  const [path, setPath] = useState(file?.path ?? '')
  const [warning, setWarning] = useState('')
  const [busy, setBusy] = useState(false)
  const blocked = busy || !path.trim() || text === original || text.length > 8000
  useEffect(() => {
    const node = modal.current!
    node.showModal()
    return () => node.close()
  }, [])
  async function review() {
    if (blocked) return
    setBusy(true)
    setWarning('')
    const result = await run({ kind: 'edit', path, version: file?.version ?? 'new', text })
    if (result.failed) { setWarning(result.detail); setBusy(false) }
    else saved(path)
  }
  return <dialog ref={modal} className="ats-approval ats-local-editor" aria-labelledby="ats-local-title"
    onKeyDown={event => event.stopPropagation()} onCancel={event => { event.preventDefault(); if (!busy) close() }}>
    <header>
      <i><Icon name="code" /></i>
      <div><h2 id="ats-local-title">{file ? '本机编辑' : '新建项目文件'}</h2>
        <small>{file ? <bdi>{file.path}</bdi> : '使用项目根目录下的相对路径，父目录需已存在。'}</small></div>
    </header>
    <form onSubmit={event => { event.preventDefault(); void review() }}>
      <div className="ats-approval-body">
        {!file && <input aria-label="新文件相对路径" value={path} onChange={event => setPath(event.target.value)}
          placeholder="例如 src/example.js" spellCheck={false} maxLength={240} disabled={busy} />}
        <textarea aria-label="编辑文件内容" spellCheck={false} dir="ltr" value={text}
          readOnly={busy} onChange={event => setText(event.target.value)} />
        <small className={text.length > 8000 ? 'ats-code-warn' : undefined}>{text.length} / 8000 · UTF-8 · 仅在本机审阅和写入</small>
        {warning && <p role="alert">{warning}</p>}
      </div>
      <footer>
        <button type="button" disabled={busy} onClick={close}>取消编辑</button>
        <button type="submit" className="ats-code-primary" disabled={blocked}>{busy ? '处理中…' : '审阅修改'}</button>
      </footer>
    </form>
  </dialog>
}
