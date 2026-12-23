import { useEffect, useRef, useState } from 'react'
import { AGENT_TEXT_MODELS, type AgentTextModel } from '../lib/bananaModels'
import { AGENT_INTERRUPTED_MESSAGE } from '../lib/nativeAgent'
import { getActiveAgentRounds } from '../store'
import type { AgentConversation } from '../types'
import { Icon } from './Icon'
import brand from './brand.svg'

export type TextChoice = { accountId: string; mask: string; model: AgentTextModel; label: string }
const options = AGENT_TEXT_MODELS.map(item => ({ ...item, label: item.label.replace('-astra', ' Astra').replace('-sol', ' Sol') }))

type Props = {
  choice?: TextChoice
  select: (next?: TextChoice) => void
  connect: () => void
}

export function TextPicker({ choice, select, connect }: Props) {
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<TextChoice[]>([])
  const [notice, setNotice] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  function close() {
    setOpen(false)
    trigger.current?.focus()
  }
  useEffect(() => {
    if (!open) return
    let active = true
    function outside(e: PointerEvent) {
      if (!menu.current?.contains(e.target as Node) && !trigger.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    void window.workbench!.textOptions().then(({ accountId, mask, models }) => {
      if (!active) return
      const next = options.filter(item => models.includes(item.model)).map(item => ({ ...item, accountId, mask }))
      setRows(next)
      if (choice && !next.some(item => item.model === choice.model && item.accountId === choice.accountId)) select(undefined)
      setNotice(next.length ? '' : '当前账户暂无可用文本模型')
    }, () => {
      if (!active) return
      select(undefined)
      setNotice('无法获取模型，请检查连接')
    })
    return () => { active = false; document.removeEventListener('pointerdown', outside) }
  }, [open, choice, select])
  useEffect(() => {
    if (open) (menu.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]') ?? menu.current?.querySelector('button'))?.focus()
  }, [open, rows, notice])
  return <div className="ats-picker" onKeyDown={event => {
    if (event.key === 'Escape') close()
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return
    event.preventDefault()
    if (!open) return trigger.current?.click()
    const buttons = Array.from(menu.current!.querySelectorAll('button'))
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    buttons[(index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus()
  }}>
    <button ref={trigger} className="ats-model" data-wb="model" aria-expanded={open} onClick={() => {
      setRows([])
      setNotice('正在查询模型…')
      setOpen(!open)
    }}>{choice?.label ?? '选择模型'}<Icon name="down" /></button>
    {open && <div ref={menu} className="ats-menu" data-wb="menu" onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== trigger.current) setOpen(false)
    }}>
      {notice && <p role="status">{notice}</p>}
      {rows.map(item => <button key={item.model} aria-pressed={choice?.model === item.model}
        onClick={() => { select(item); close() }}>{item.label}</button>)}
      <button className="ats-manage" onClick={() => { close(); connect() }}>管理连接</button>
    </div>}
  </div>
}

export function firstCodeBlock(reply?: string) {
  if (!reply) return null
  const match = /(?:^|\n)```([\w.+#-]*)[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t]*(?=\r?\n|$)/.exec(reply)
  return match && {
    language: match[1], content: match[2],
    before: reply.slice(0, match.index).trimEnd(),
    after: reply.slice(match.index + match[0].length).trimStart(),
  }
}

export function TextTimeline({ conversation }: { conversation: AgentConversation }) {
  const end = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  useEffect(() => {
    const container = end.current!.parentElement!
    const update = () => { follow.current = container.scrollHeight - container.scrollTop - container.clientHeight < 60 }
    container.addEventListener('scroll', update)
    return () => container.removeEventListener('scroll', update)
  }, [])
  useEffect(() => {
    if (follow.current) end.current?.scrollIntoView({ block: 'nearest' })
  }, [conversation])
  return <>
    {getActiveAgentRounds(conversation).map(round => {
      const answer = conversation.messages.find(message => message.id === round.assistantMessageId)?.content
      const code = round.status === 'done' && firstCodeBlock(answer)
      return <section className="ats-turn" key={round.id}>
        <div className="ats-prompt">{round.prompt}</div>
        <div className="ats-assistant"><img className="ats-mark" src={brand} alt="" /><strong>艾特智绘</strong>
          {round.status === 'running' && <span role="status">正在回复…</span>}
        </div>
        {code ? <>
          <div className="ats-text">{code.before}</div>
          <details className="ats-snippet">
            <summary>查看代码 · {code.language || '纯文本'}</summary>
            <pre className="ats-code">{code.content}</pre>
          </details>
          <div className="ats-text">{code.after}</div>
        </> : answer && <div className="ats-text">{answer}</div>}
        {round.error === AGENT_INTERRUPTED_MESSAGE && <small>{round.error} · 未自动重发，请先核对请求记录</small>}
      </section>
    })}
    <div ref={end} />
  </>
}

export function CodePreview({ language, content }: { language: string; content: string }) {
  const [notice, setNotice] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(content)
      setNotice('已复制')
    } catch { setNotice('请手动复制') }
  }
  return <>
    <div className="ats-code-head">
      <Icon name="file" /><strong className="truncate">{language || '代码'} · 片段 1</strong>
      <span className="ats-gap" />
      <button onClick={copy}><Icon name="copy" />{notice || '复制代码'}</button>
    </div>
    <pre className="ats-code"><code>{content}</code></pre>
  </>
}
