import { useEffect, useMemo, useRef, useState } from 'react'
import type { ModelDescriptor } from './models/selection'
import { AGENT_INTERRUPTED_MESSAGE } from '../lib/nativeAgent'
import type { WorkbenchBridge, ReasoningEffort, TaskMode, TaskProgress, TextTask } from './runtime/contracts'
import { Icon } from './Icon'
import brand from './brand.svg'
import { snippetLabel, type CodeBlock } from './codeBlocks'
import { completedBlocks } from './taskAssets'
import type { CreateFromText } from './DialogueActions'
import { TaskRun, toolLabel, type RunProps } from './TaskRun'
import './textTimeline.css'

export type TextChoice = { accountId: string; mask: string; model: string; protocol: ModelDescriptor['protocol']; label: string
  effort?: ReasoningEffort; engine?: Exclude<TaskMode, 'chat'>; preview?: boolean; agentOnly?: boolean; coreUnavailable?: boolean }
const protocols = { responses: 'Responses', messages: 'Messages', gemini: 'Gemini API' }

type Props = {
  defaults?: { key: string; model: string }
  chatOnly?: boolean
  running: boolean
  session: string
  choice?: TextChoice
  select: (next?: TextChoice) => void
  connect: () => void
}

const strengths = { low: '低', medium: '中', high: '高' }
const supportsEffort = (item?: TextChoice) => item?.protocol === 'responses' && item.model.startsWith('gpt-')
function preference(key: string) {
  try { return localStorage.getItem(key) } catch { return null }
}

function saveChoice(item: TextChoice, key?: string) {
  if (key) {
    try {
      localStorage.setItem(key, item.model)
      if (item.effort) localStorage.setItem(key + '.' + item.model, item.effort)
    } catch { /* Preferences are optional in restricted profiles. */ }
  }
}

function choices({ accountId, mask, options, agents = [], preview = [] }: Awaited<ReturnType<WorkbenchBridge['textOptions']>>,
  key?: string, chatOnly?: boolean) {
  const next = options.filter(row => !chatOnly || !row.agentOnly).map(({ modelId, displayName, protocol, agentOnly, coreUnavailable }) => ({
    model: modelId, label: displayName, protocol, accountId, mask, preview: preview.includes(modelId),
    engine: agents.find(agent => agent.modelId === modelId)?.mode, agentOnly, coreUnavailable,
  }))
  return next.map((item): TextChoice => {
    if (!key || !supportsEffort(item)) return item
    const saved = preference(key + '.' + item.model)
    return { ...item, effort: saved === 'low' || saved === 'high' ? saved : 'medium' }
  })
}

function preferredTool(rows: TextChoice[], model?: string) {
  const tools = rows.filter(item => item.engine && !item.coreUnavailable)
  return tools.find(item => item.model === model) ?? tools.find(item => item.model === 'gpt-6.3-astra') ?? tools[0]
}

// Refresh the active account before offering a switch. Never grant write access here.
export function ToolSwitch({ session, accountId, storageKey, select }: {
  session: string; accountId: string; storageKey?: string; select: (item: TextChoice) => void
}) {
  const [candidate, setCandidate] = useState<TextChoice>()
  const [message, setMessage] = useState('正在查询可用模型…')
  useEffect(() => {
    let active = true
    setCandidate(undefined)
    void window.workbench!.textOptions(session).then(result => {
      if (!active) return
      if (result.accountId !== accountId) return setMessage('账户已变化，请重新选择模型。')
      setCandidate(preferredTool(choices(result, storageKey)))
      setMessage('此账户暂无可用的工具模型，请检查模型授权或本机核心。')
    }, () => { if (active) setMessage('查询失败，请从右下角重新选择模型。') })
    return () => { active = false }
  }, [session, accountId, storageKey])
  return candidate && candidate.accountId === accountId
    ? <button type="button" data-switch-tool onClick={() => {
      saveChoice(candidate, storageKey)
      select(candidate)
    }}>切换到 {candidate.label}</button>
    : <p role="status">{message}</p>
}

export function TextPicker({ defaults, running, session, choice, select, connect, chatOnly }: Props) {
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<TextChoice[]>([])
  const [notice, setNotice] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const key = defaults?.key
  const fallback = defaults?.model
  function pick(item: TextChoice) {
    saveChoice(item, key)
    select(item)
    close()
  }
  function close() {
    setOpen(false)
    trigger.current?.focus()
  }
  useEffect(() => {
    if (!open && (!key || choice)) return
    let active = true
    function outside(e: PointerEvent) {
      if (!menu.current?.contains(e.target as Node) && !trigger.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    void window.workbench!.textOptions(session).then(result => {
      if (!active) return
      const available = choices(result, key, chatOnly)
      setRows(available)
      if (key && !choice && available.length) {
        const saved = preference(key)
        const chat = available.filter(item => !item.agentOnly)
        select(chat.find(item => item.model === saved) ?? preferredTool(chat, fallback) ?? chat.find(item => item.model === fallback)
          ?? chat.find(item => item.model === 'gpt-6.3-astra') ?? chat[0] ?? available[0])
      }
      if (choice && !available.some(item => item.model === choice.model && item.accountId === choice.accountId &&
        item.engine === choice.engine && item.protocol === choice.protocol && item.preview === !!choice.preview &&
        !!item.agentOnly === !!choice.agentOnly && !!item.coreUnavailable === !!choice.coreUnavailable)) select(undefined)
      setNotice(available.length ? '' : '当前账户暂无可用文本模型')
    }, error => {
      if (!active) return
      select(undefined)
      setNotice(/(UNAUTHORIZED|FORBIDDEN|NO_CREDENTIAL|STALE_PROFILE)$/.test(String(error))
        ? '账户或权限已变化，请重新连接后选择模型。' : '无法获取模型，请检查网络后重试。')
    })
    return () => { active = false; document.removeEventListener('pointerdown', outside) }
  }, [open, choice, select, session, chatOnly, key, fallback])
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
    <button disabled={running} title={choice?.model} ref={trigger} className="ats-model" data-wb="model" aria-expanded={open} onClick={() => {
      setRows([])
      setNotice('正在查询模型…')
      setOpen(!open)
    }}><span className="truncate">{choice?.label ?? '选择模型'}</span>{key && choice?.effort
      ? <span className="ats-strength" title="思考强度">{strengths[choice.effort]}</span> : <Icon name="down" />}</button>
    {open && <div ref={menu} className="ats-menu" data-wb="menu" onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== trigger.current) setOpen(false)
    }}>
      {notice && <p role="status">{notice}</p>}
      {key && choice && supportsEffort(choice) && rows.some(item => item.model === choice.model) &&
        <div className="ats-efforts" role="radiogroup" aria-label="思考强度">思考强度
          {(Object.keys(strengths) as ReasoningEffort[]).map(level =>
            <button key={level} role="radio" aria-checked={choice.effort === level}
              onClick={() => pick({ ...choice, effort: level })}>{strengths[level]}</button>)}
        </div>}
      {rows.length > 0 && <p>账户 {rows[0].mask} · 按本次授权显示</p>}
      {rows.map(item => <button aria-label={item.label} title={item.model} key={item.model} aria-pressed={choice?.model === item.model}
        aria-description={`${protocols[item.protocol]} · ${toolLabel(item.protocol, item.engine)}${item.preview ? ' · 预览' : ''}${item.agentOnly ? ' · 仅智能体' : ''}${item.coreUnavailable ? ' · 核心未就绪' : ''}`}
        onClick={() => pick(item)}>{item.label}<small aria-hidden="true">
          {protocols[item.protocol]}{item.preview ? ' · 预览' : ''}
          <b>{item.engine ? '支持工具 · ' : ''}{toolLabel(item.protocol, item.engine)}{item.agentOnly && ' · 仅智能体'}{item.coreUnavailable && ' · 核心未就绪'}</b>
        </small></button>)}
      <button className="ats-manage" onClick={() => { close(); connect() }}>管理连接</button>
    </div>}
  </div>
}

export function conversationMarkdown({ turns }: TextTask) {
  return '# 艾特智绘对话\n\n' + turns.map(({ prompt, answer, status }, index) => {
    const state = status === 'running' ? '（回复中）' : status === 'error' ? '（未完成）' : ''
    return `## 第 ${index + 1} 轮 · 提问\n\n${prompt}\n\n### 艾特智绘${state}\n\n${answer}`
  }).join('\n\n') + '\n'
}

function exportConversation(conversation: TextTask) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([conversationMarkdown(conversation)], { type: 'text/markdown;charset=utf-8' }))
  link.href = url
  link.download = `艾特智绘对话-${Date.now()}.md`
  try {
    link.click()
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

export function TextTimeline({ conversation, onReuse, onCreate, progress, timeline, onResume, resumeLabel, openCode }: RunProps & {
  conversation: TextTask
  timeline?: TaskProgress[]
  onReuse?: (text: string) => void
  onCreate?: CreateFromText
}) {
  const end = useRef<HTMLDivElement>(null)
  const records = useMemo(() => new Map(timeline?.map(row => [row.turn, row])), [timeline])
  const follow = useRef(true)
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const needle = query.trim().toLowerCase()
  const hits = useMemo(() => needle ? conversation.turns.flatMap(({ prompt, answer }, i) =>
    prompt.toLowerCase().includes(needle) || answer.toLowerCase().includes(needle) ? [i] : []) : [],
  [conversation.turns, needle])
  const position = cursor < hits.length ? cursor : 0
  const current = hits[position]
  function search(text: string) {
    setQuery(text)
    setCursor(0)
  }
  function step(delta: number) {
    if (hits.length) setCursor((position + delta + hits.length) % hits.length)
  }
  function jump(latest: boolean) {
    search('')
    follow.current = latest
    if (latest) end.current?.scrollIntoView({ block: 'end' })
    else end.current?.parentElement?.querySelector('.ats-turn')?.scrollIntoView({ block: 'start' })
  }
  useEffect(() => {
    if (current === undefined) return
    const turn = end.current?.parentElement?.querySelector<HTMLElement>('.ats-turn[data-match]')
    if (!turn) return
    const target = Array.from(turn.querySelectorAll<HTMLElement>('.ats-prompt, .ats-text, pre'))
      .find(element => element.textContent?.toLowerCase().includes(needle))
    const code = target?.closest('details')
    if (code) code.open = true
    const destination = target ?? turn
    destination.scrollIntoView({ block: 'start' })
  }, [current, needle])
  useEffect(() => {
    const container = end.current!.parentElement!
    const update = () => { follow.current = container.scrollHeight - container.scrollTop - container.clientHeight < 60 }
    container.addEventListener('scroll', update)
    return () => container.removeEventListener('scroll', update)
  }, [])
  useEffect(() => {
    if (!needle && follow.current) end.current?.scrollIntoView({ block: 'nearest' })
  }, [conversation, needle, progress])
  return <>
    <div className="ats-chat-tools">
      <input type="search" aria-label="搜索当前对话" placeholder="搜索当前对话" value={query}
        onChange={event => search(event.target.value)} onKeyDown={event => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') {
            event.preventDefault()
            step(event.shiftKey ? -1 : 1)
          }
          if (event.key === 'Escape') search('')
        }} />
      {needle && <>
        <span role="status">{hits.length ? `${position + 1}/${hits.length} 轮` : '无匹配'}</span>
        <button type="button" aria-label="上一个匹配轮次" disabled={hits.length < 2} onClick={() => step(-1)}><Icon name="left" /></button>
        <button type="button" aria-label="下一个匹配轮次" disabled={hits.length < 2} onClick={() => step(1)}><Icon name="right" /></button>
      </>}
      {conversation.turns.length > 1 && <>
        <button type="button" title="回到第一轮提问" onClick={() => jump(false)}>首轮</button>
        <button type="button" title="跳到末尾，跟随最新回复" onClick={() => jump(true)}>最新</button>
      </>}
      <button type="button" onClick={() => exportConversation(conversation)}
        title="以 Markdown 明文保存当前提问和回复，不含草稿">导出 Markdown</button>
    </div>
    {conversation.turns.map((round, index) => {
      const answer = round.answer
      const past = index + 1 < conversation.turns.length ? records.get(index + 1) : undefined
      const blocks = completedBlocks(round)
      return <section className="ats-turn" key={index} data-match={index === current || undefined}>
        <div className="ats-prompt">{round.prompt}</div>
        <div className="ats-assistant"><img className="ats-mark" src={brand} alt="" /><strong>艾特智绘</strong>
          {round.status === 'running' && (!progress || progress.mode === 'chat') && <span role="status">正在回复…</span>}
        </div>
        {progress?.turn === index + 1 && index === conversation.turns.length - 1 &&
          <TaskRun progress={progress} resumeLabel={resumeLabel} openCode={openCode}
            onResume={round.status === 'error' ? onResume : undefined} />}
        {past && <details className="ats-past-run">
          <summary>{past.model} · {(past.priorRequests ?? 0) + past.requests} 次请求 · 查看执行记录</summary>
          <TaskRun progress={past} historical />
        </details>}
        {blocks.length ? <>
          {blocks.map((code, i) => <div key={code.start}>
            <div className="ats-text">{answer.slice(blocks[i - 1]?.end ?? 0, code.start).trim()}</div>
            <details className="ats-snippet" data-snippet={`${index + 1}-${i + 1}`}>
              <summary>查看代码 · {snippetLabel(code, i)}</summary>
              <pre className="ats-code">{code.content}</pre>
            </details>
          </div>)}
          <div className="ats-text">{answer.slice(blocks.at(-1)!.end).trimStart()}</div>
        </> : answer && <div className="ats-text">{answer}</div>}
        {round.error && <small>{round.error}{round.error === AGENT_INTERRUPTED_MESSAGE && ' · 未自动重发，请先核对请求记录'}</small>}
        {(onReuse || (answer && round.status !== 'running')) && <div className="ats-turn-actions">
          {answer && round.status !== 'running' && <CopyText content={answer} label="复制回复" />}
          {onReuse && <button type="button" title="将这条提问追加到草稿，不会自动发送"
            onClick={() => onReuse(round.prompt)}>复用提问</button>}
          {onCreate && round.status === 'done' && answer.trim() && <>
            <button type="button" onClick={() => onCreate('image', answer)}>回复转图片</button>
            <button type="button" onClick={() => onCreate('video', answer)}>回复转视频</button>
          </>}
        </div>}
      </section>
    })}
    <div ref={end} />
  </>
}

export function CodePreview({ blocks }: { blocks: CodeBlock[] }) {
  const [index, select] = useState(0)
  const block = blocks[index] ?? blocks[0]
  return <>
    <div className="ats-code-head">
      <Icon name="file" />
      {blocks.length === 1 ? <strong className="truncate">{snippetLabel(block, 0)}</strong>
        : <select aria-label="预览片段" value={index} onChange={event => select(Number(event.target.value))}>
          {blocks.map((item, i) => <option key={i} value={i}>{snippetLabel(item, i)}</option>)}
        </select>}
      <span className="ats-gap" />
      <CopyText key={index} content={block.content} label="复制代码" />
    </div>
    <pre key={index} className="ats-code"><code>{block.content}</code></pre>
  </>
}

function CopyText({ content, label }: { content: string; label: string }) {
  const [notice, setNotice] = useState('')
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 2500)
    return () => clearTimeout(timer)
  }, [notice])
  async function copy() {
    try {
      await navigator.clipboard.writeText(content)
      setNotice('已复制')
    } catch { setNotice('请手动复制') }
  }
  return <button type="button" onClick={copy} aria-live="polite"><Icon name="copy" />{notice || label}</button>
}
