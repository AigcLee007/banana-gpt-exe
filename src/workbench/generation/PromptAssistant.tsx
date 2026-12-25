import { useEffect, useRef, useState } from 'react'
import { sendTextInput } from '../../lib/nativeAgent'
import { withDesktopWork } from '../../lib/desktopWorkActivity'
import { useStore } from '../../store'
import type { TextChoice } from '../TextChat'
import { canPersistDraft } from '../workspaceStore'

type Props = {
  choice?: TextChoice
  prompt: string
  apply: (text: string) => void
  kind: '图片' | '视频'
  limit: number
  active?: boolean
}

export function PromptAssistant({ choice, prompt, apply, kind, limit, active }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const pending = useRef<AbortController | null>(null)
  const [operation, setOperation] = useState('优化提示词')
  const [answer, setAnswer] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const valid = (text: string) => canPersistDraft(useStore.getState().settings, text)
  useEffect(() => {
    if (active === false) dialog.current?.close()
    return () => pending.current?.abort()
  }, [active, choice?.model, choice?.accountId])
  function open(name: string) {
    setOperation(name)
    setAnswer('')
    setError('')
    dialog.current?.showModal()
  }
  async function run() {
    if (!choice || !valid(prompt) || pending.current || !dialog.current?.open || active === false) return
    const abort = pending.current = new AbortController()
    setBusy(true)
    setError('')
    const instruction = operation === '译为英文' ? '将提示词翻译为英语，保留引号内原文' :
      `优化${kind}提示词，保留原意与指定文字，补充${kind === '图片' ? '构图、光线和色彩' : '镜头、动作与节奏'}`
    const content = `${instruction}。仅返回提示词，最多 ${Math.min(2000, limit)} 字。\n${prompt}`
    try {
      const result = await withDesktopWork(() => sendTextInput(choice.accountId, choice.model,
        [{ role: 'user', content }], abort.signal, () => {}))
      if (abort.signal.aborted) return
      if (!result.text.trim() || !valid(result.text) || result.text.length > limit) throw Error()
      setAnswer(result.text.trim())
    } catch {
      if (!abort.signal.aborted) setError('未得到可用文本，请核对本站请求记录后再试。')
    } finally {
      pending.current = null
      setBusy(false)
    }
  }
  return <div className="wb-tools">
    {['优化提示词','译为英文'].map(name => <button key={name} disabled={!prompt.trim() || busy} onClick={() => open(name)}>{name}</button>)}
    <dialog className="wb-sheet" ref={dialog} aria-label="提示词助手" onClose={() => pending.current?.abort()}>
      <header><strong>{operation}</strong><button onClick={() => dialog.current?.close()}>{busy ? '停止并关闭' : '关闭助手'}</button></header>
      <p>{prompt}</p>
      {answer ? <><textarea aria-label="候选提示词" rows={6} value={answer} onChange={e => setAnswer(e.target.value)} maxLength={limit}/>
        <button disabled={!answer.trim() || !valid(answer)} onClick={() => { apply(answer); dialog.current?.close() }}>采用并返回</button></> :
        !choice ? <p>请先返回工作台，在对话框选择文字模型。</p> :
        !valid(prompt) ? <p role="alert">请先移除疑似密钥。</p> : <>
          <p>{choice.label} · {choice.mask} · 只发送以上文字及改写要求。按本站计费，不会自动生成{kind}。</p>
          <button disabled={busy} onClick={run}>{busy ? '正在处理…' : '确认调用文字模型'}</button>
        </>}
      {error && <p role="alert">{error}</p>}
    </dialog>
  </div>
}
