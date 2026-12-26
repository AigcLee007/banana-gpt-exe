import { useEffect, useRef, useState } from 'react'
import { withDesktopWork } from '../lib/desktopWorkActivity'
import { sendTextInput } from '../lib/nativeAgent'
import { useStore } from '../store'
import type { TextChoice } from './TextChat'
import type { DesktopProgress } from './runtime/contracts'
import { canPersistDraft } from './workspaceStore'

const labels = {
  waiting: '等待窗口授权与焦点', typing: '正在输入并回读', paused: '已暂停，请在授权窗口重新确认',
  cancelled: '已停止，请手动检查记事本', verified: '回读一致', blocked: '无法操作，请检查窗口与系统权限',
}
const safe = (text: string) => !!text.trim() && text.length <= 240 &&
  !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]|密码|验证码|支付口令|私钥|password|one.time.code|\d{13,19}/iu.test(text) &&
  canPersistDraft(useStore.getState().settings, text)

type Props = {
  session: string
  task: string
  choice?: TextChoice
  disabled: boolean
  save?: (text: string) => void
}

export function DesktopControl({ session, task, choice, disabled, save }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const pending = useRef<AbortController | null>(null)
  const active = useRef(false)
  const [busy, setBusy] = useState<'model' | 'native'>()
  const [goal, setGoal] = useState('')
  const [text, setText] = useState('')
  const [click, setClick] = useState(false)
  const [progress, setProgress] = useState<DesktopProgress>()
  const [error, setError] = useState('')
  const action = window.workbench?.desktopAction
  function stop() {
    pending.current?.abort()
    if (active.current) void action?.(session, task, { kind: 'stop' }).catch(() => {})
  }
  useEffect(() => stop, [session, task])
  useEffect(() => { if (disabled) dialog.current?.close() }, [disabled])
  if (!window.workbench?.desktopAvailable || !action) return null

  async function plan() {
    if (!choice || !safe(goal) || busy || pending.current || active.current) return
    const abort = pending.current = new AbortController()
    setBusy('model')
    setError('')
    setText('')
    setProgress(undefined)
    setClick(false)
    try {
      const content = '为用户指定的空白记事本拟定一次输入。仅返回 JSON 对象 {"text":"一行普通文字，最多240字","click":false}。只有明确要求点击才设 true。不得包含凭据、快捷键、路径或其他动作。\n' + goal
      const result = await withDesktopWork(() => sendTextInput(choice.accountId, choice.model,
        [{ role: 'user', content }], abort.signal, () => {}))
      if (abort.signal.aborted) return
      const proposal = JSON.parse(result.text)
      if (typeof proposal?.text !== 'string' || !safe(proposal.text) ||
          typeof proposal.click !== 'boolean' || Object.keys(proposal).length !== 2) throw Error()
      setText(proposal.text)
      setClick(proposal.click)
    } catch {
      if (!abort.signal.aborted) setError('未得到安全的单行方案，请先核对调用记录。')
    } finally {
      pending.current = null
      setBusy(undefined)
    }
  }
  async function start() {
    if (!action || disabled || busy || active.current || pending.current || !safe(text)) return
    active.current = true
    setBusy('native')
    setError('')
    setProgress({ state: 'waiting', count: 0 })
    try {
      const result = await action(session, task, { kind: 'start', text, click }, state => {
        if (dialog.current?.open && active.current && state.state !== 'verified') setProgress(state)
      })
      if (typeof result === 'boolean') throw Error()
      if (dialog.current?.open) setProgress(result)
    } catch {
      setProgress({ state: 'blocked', count: 0 })
    } finally {
      active.current = false
      setBusy(undefined)
    }
  }
  return <>
    <button className="wb-launch" disabled={disabled || !!busy} onClick={() => dialog.current?.showModal()}>电脑操作</button>
    <dialog ref={dialog} className="wb-sheet" aria-label="电脑操作" onClose={() => {
      stop()
      setText('')
      setGoal('')
      setClick(false)
      setProgress(undefined)
      setError('')
    }}>
      <header><strong>电脑操作 · Windows 记事本</strong>
        <button onClick={() => dialog.current?.close()}>停止并关闭</button></header>
      <p>先打开空白记事本，与授权窗口并排放置。授权后点击编辑区并松开鼠标。操作中移动鼠标、按键或切换窗口会暂停。不会上传屏幕或回读内容。</p>
      {choice ? <>
        <textarea aria-label="操作要求" maxLength={240} rows={2} disabled={!!busy} placeholder="可选，例如写一句春茶海报标题"
          value={goal} onChange={e => setGoal(e.target.value)} />
        <p>{choice.label} · {choice.mask} · 仅发送操作要求和格式说明。按模型用量计费，生成后请核对。</p>
        <button disabled={!!busy || !safe(goal)} onClick={plan}>{busy === 'model' ? '拟定中…' : '确认调用模型拟定操作'}</button>
      </> : <p>可先在对话框选择文字模型拟定操作，也可直接填写下方文字。</p>}
      <textarea aria-label="待输入文字" rows={3} maxLength={240} disabled={!!busy} placeholder="本机输入的单行文字，最多 240 字"
        value={text} onChange={e => { setProgress(undefined); setText(e.target.value) }} />
      <label><input type="checkbox" disabled={!!busy} checked={click}
        onChange={e => { setProgress(undefined); setClick(e.target.checked) }} /> 输入前单击编辑区左上角一次</label>
      {text && !safe(text) && <p role="alert">请使用非空的单行普通文字，移除凭据或特殊字符。</p>}
      {error && <p role="alert">{error}</p>}
      {progress && <p role="status">{labels[progress.state]} · 已核对 {progress.count} 字</p>}
      {busy === 'native' ? <>
        <button onClick={() => void action(session, task, { kind: 'pause' }).catch(stop)}>暂停操作</button>
        <button onClick={stop}>停止并接管</button>
      </> : progress?.state === 'verified' ? <>
        <p>记事本仍由你保存。可另行审批，将核对过的文字新建为项目文件。</p>
        <button disabled={!save} onClick={() => { dialog.current?.close(); save?.(text) }}>
          {save ? '申请新建工作台回读.txt' : '请先绑定可写项目目录'}</button>
      </> : <button disabled={!!busy || !safe(text) || disabled} onClick={start}>打开授权窗口</button>}
    </dialog>
  </>
}
