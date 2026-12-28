import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { AppMode } from '../types'
import { Icon } from './Icon'
import brand from './brand.svg'
import './workbench.css'

const tabs = [
  ['browser', 'monitor', '预览'],
  ['changes', 'diff', '变更'],
  ['terminal', 'term', '终端'],
  ['library', 'gallery', '素材'],
] as const
export type Panel = (typeof tabs)[number][0]
type Props = {
  prompt: string
  setPrompt: (value: string) => void
  theme: 'light' | 'dark'
  project: string
  folder?: string
  title: string
  skills?: (close:()=>void, library:()=>void) => ReactNode
  profile: ReactNode
  projects: ReactNode
  timeline: ReactNode | ((open: (panel: Panel) => void) => ReactNode)
  panels: Record<Exclude<Panel, 'library'>, ReactNode> & {
    library: ReactNode | ((locate: (id: string) => void, visible: boolean) => ReactNode)
  }
  status: Record<Panel, string>
  branch?: string
  changes?: number
  models?: string[]
  text?: {
    label?: string
    status: string
    chooseFolder?: () => void
    folderStatus?: string
    folderHint?: string
    running: boolean
    agent?: boolean
    ready?: boolean
    permissions?: ReactNode
    projects?: ReactNode
    accessLabel?: string
    notice?: string
    consent?: ReactNode
    actions?: ReactNode
    picker: ReactNode
    onStop: () => void
  }
  editor?: ReactNode | ((open: (panel: Panel) => void) => ReactNode)
  mode?: 'image' | 'video'
  navigate?: (mode?: 'image' | 'video') => void
  onNew?: () => void
  decorations?: ReactNode
  modal?: ReactNode
  chatFirst?: boolean
  layoutKey?: string
  resumeKey?: string
  ready?: boolean
  onSettings: () => void
  onConnection?: () => void
  connectFirst?: boolean
  onLegacy: (mode: AppMode) => void
  onContinue: (prompt: string) => void
}

export function Workbench(props: Props) {
  const [skillsOpen,setSkillsOpen] = useState(false)
  const [panel, setPanel] = useState<Panel>('browser')
  const [view, setView] = useState<'both' | 'focus' | 'chat'>('both')
  const [collapsed, setCollapsed] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const [split, setSplit] = useState(49.2)
  const [loadedKey, setLoadedKey] = useState<string>()
  const [recent, setRecent] = useState<Props['mode']>()
  const clamp = (n: number) => Math.max(35, Math.min(65, n))
  useEffect(() => {
    let saved: { panel?: string; view?: string; collapsed?: boolean; split: number } | undefined
    try { if (props.layoutKey) saved = JSON.parse(localStorage.getItem(props.layoutKey) || 'null') }
    catch { /* Invalid preferences are reset. */ }
    setPanel(tabs.find(([id]) => id === saved?.panel)?.[0] ?? 'browser')
    setView(saved?.view === 'chat' || saved?.view === 'focus' ? saved.view
      : !saved && props.chatFirst ? 'chat' : 'both')
    setCollapsed(saved?.collapsed === true)
    setSplit(saved && Number.isFinite(saved.split) ? clamp(saved.split) : 49.2)
    setLoadedKey(props.layoutKey)
  }, [props.layoutKey, props.chatFirst])
  useEffect(() => {
    if (props.folder) setView(current => current === 'focus' ? 'both' : current)
  }, [props.folder, props.resumeKey])
  useEffect(() => {
    if (!props.layoutKey || loadedKey !== props.layoutKey) return
    try { localStorage.setItem(props.layoutKey, JSON.stringify({ panel, view, collapsed, split })) }
    catch { /* Preferences are optional. */ }
  }, [props.layoutKey, loadedKey, panel, view, collapsed, split])
  useEffect(() => {
    const key = props.resumeKey
    try {
      if (key && props.mode) localStorage.setItem(key, props.mode)
      const value = key && localStorage.getItem(key)
      setRecent(value === 'image' || value === 'video' ? value : undefined)
    } catch { setRecent(undefined) }
  }, [props.resumeKey, props.mode])
  const [menu, setMenu] = useState<'models' | 'modes' | 'projects' | 'more' | null>(null)
  const [model, setModel] = useState(props.models?.[0])
  const { prompt, setPrompt } = props
  const input = useRef<HTMLTextAreaElement>(null)
  const compose = useRef<HTMLDivElement>(null)
  const timeline = useRef<HTMLDivElement>(null)
  function locateSnippet(id: string) {
    const target = timeline.current?.querySelector<HTMLDetailsElement>(`details[data-snippet="${CSS.escape(id)}"]`)
    if (!target) return
    setView('both')
    requestAnimationFrame(() => {
      if (!timeline.current?.contains(target)) return
      target.open = true
      const summary = target.querySelector('summary')
      summary?.focus({ preventScroll: true })
      summary?.scrollIntoView({ block: 'center' })
    })
  }
  function renderPanel(id: Panel) {
    const content = props.panels[id]
    return typeof content === 'function' ? content(locateSnippet, !props.mode && panel === id) : content
  }
  function start() {
    props.navigate?.()
    setMenu(null)
    setView(view => view === 'chat' ? view : 'both')
    if (props.onNew) props.onNew()
    else setPrompt('')
    input.current?.focus()
  }
  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (!compose.current?.contains(e.target as Node)) setMenu(null)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(null)
      if (!skillsOpen && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        start()
      }
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', key)
    }
  }, [setPrompt, props.onNew, skillsOpen])
  function open(next: Panel) {
    props.navigate?.()
    setPanel(next)
    if (view === 'chat') setView('both')
  }
  function proceed() {
    if (props.text && (!props.text.label || props.text.ready === false || props.text.running)) return
    if (prompt.trim()) props.onContinue(prompt)
  }
  return (
    <div id="atstudio" style={{ colorScheme: props.theme }} data-view={view} data-no-nav={collapsed || undefined} data-drawer={drawer || undefined}>
      <div className="ats-frame" data-wb="frame" data-ready={props.ready ?? true}>
        {props.modal}
        {skillsOpen && props.skills?.(() => setSkillsOpen(false), () => {
          setSkillsOpen(false)
          open('library')
        })}
        {drawer && <button className="ats-scrim" aria-label="关闭导航" onClick={() => setDrawer(false)} />}
        <aside onClick={() => setDrawer(false)} className="ats-nav" data-wb="nav">
          <div className="ats-brand" data-wb="brand">
            <img className="ats-mark" src={brand} alt="" />
            艾特智绘
            <button className="ats-icon" onClick={() => setCollapsed(true)} aria-label="收起侧栏">
              <Icon name="panel" />
            </button>
          </div>
          <button className="ats-new" data-wb="new" onClick={start}>
            <Icon name="plus" />
            新建任务<span>Ctrl N</span>
          </button>
          <div className="ats-section">
            <button
              className="ats-n"
              onClick={() => {
                setView('both')
                props.navigate?.()
                setPanel('browser')
              }}
              aria-current={props.mode ? undefined : "page"}
            >
              <Icon name="desk" />
              工作台
            </button>
            <button className="ats-n" aria-current={props.mode === 'image' ? "page" : undefined} onClick={() => props.navigate ? props.navigate('image') : props.onLegacy('gallery')}>
              <Icon name="image" />
              图片创作
            </button>
            <button className="ats-n" aria-current={props.mode === 'video' ? "page" : undefined} onClick={() => props.navigate ? props.navigate('video') : props.onLegacy('video')}>
              <Icon name="video" />
              视频创作
            </button>
            <button className="ats-n" onClick={() => open('library')}>
              <Icon name="gallery" />
              素材库
            </button>
            {recent && !props.mode && <button className="ats-n" onClick={() => props.navigate?.(recent)}>
              <Icon name={recent} />继续上次{recent === 'image' ? '图片' : '视频'}创作
            </button>}
            <button className="ats-n" disabled={!props.skills} title={props.skills ? undefined : '请先打开工作台项目'}
              onClick={() => { setDrawer(false); setSkillsOpen(true) }}>
              <Icon name="blocks" />
              技能中心
            </button>
          </div>
          {props.projects}
          <div className="ats-profile" data-wb="profile">
            {props.profile}
            <button className="ats-icon" aria-label="设置" onClick={props.onSettings}>
              <Icon name="settings" />
            </button>
          </div>
        </aside>
        <div className="ats-main">
          <header className="ats-top" data-wb="top">
            <button className="ats-icon ats-show" onClick={e => {
              setCollapsed(false)
              setDrawer((e.currentTarget.closest('#atstudio')?.clientWidth ?? 1000) <= 925)
            }} aria-label="打开侧栏">
              <Icon name="panel" />
            </button>
            <Icon name="folder" />
            <span className="truncate ats-project-name" title={props.project}>{props.project}</span>
            <em>/</em>
            <strong className="truncate">{props.title}</strong>
            {props.branch && (
              <button className="ats-icon ats-more" onClick={() => open('changes')} aria-label="任务信息">
                <Icon name="more" />
              </button>
            )}
            <div className="ats-gap" />
            {props.branch ? (
              <button className="ats-branch" onClick={() => open('changes')}>
                <Icon name="branch" />
                {props.branch}
                <Icon name="down" />
              </button>
            ) : (
              <button className="ats-branch" onClick={() => props.onLegacy('agent')}>
                打开经典 Agent
              </button>
            )}
            <span className="ats-vline" />
            <button
              className="ats-icon"
              onClick={() => setView(view === 'both' ? 'chat' : 'both')}
              hidden={!!props.mode} aria-label="切换预览区"
            >
              <Icon name="split" />
            </button>
            {props.decorations}
          </header>
          {typeof props.editor === 'function' ? props.editor(open) : props.editor}
          <div className="ats-work" hidden={!!props.mode} data-wb="work"
            style={{ '--chat-share': `${split}%` } as React.CSSProperties}>
            {view === 'both' && props.layoutKey && <div role="separator" aria-label="调整对话宽度" aria-orientation="vertical"
              className="ats-divider" tabIndex={0} aria-valuenow={split} aria-valuemin={35} aria-valuemax={65}
              style={{ left: `${split}%` }} onDoubleClick={() => setSplit(49.2)}
              onKeyDown={e => {
                if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                  e.preventDefault()
                  setSplit(n => clamp(Math.round(n) + (e.key === 'ArrowLeft' ? -2 : 2)))
                }
                if (e.key === 'Home') setSplit(49.2)
              }}
              onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
              onPointerMove={e => {
                if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
                const box = e.currentTarget.parentElement!.getBoundingClientRect()
                setSplit(clamp(Math.round(100 * (e.clientX - box.left) / box.width)))
              }} />}
            <main className="ats-chat" data-wb="chat">
              <div className="ats-timeline" data-wb="timeline" ref={timeline}>
                {typeof props.timeline === 'function' ? props.timeline(open) : props.timeline}
              </div>
              <div className="ats-compose" data-wb="compose" data-compact={!!props.text} ref={compose}>
                {props.text?.notice && <small role="status">{props.text.notice}</small>}
                {props.text && <div className="ats-project-strip" data-wb="context">
                  <button title="切换项目" aria-expanded={menu === 'projects'}
                    onClick={() => setMenu(menu === 'projects' ? null : 'projects')}>
                    <Icon name="laptop" /><span>此计算机</span>
                  </button>
                  <button className="ats-folder-link" title={props.text.folderHint ?? '选择项目文件夹'}
                    aria-label={props.folder ? [props.folder, props.text.folderStatus].join(' ').trim() : '选择项目文件夹'}
                    disabled={!props.folder && !props.text.chooseFolder}
                    onClick={() => { setMenu(null); if (props.folder) open('changes'); else props.text?.chooseFolder?.() }}>
                    <Icon name="folder" /><span className="truncate">{props.folder || '选择项目文件夹'}</span>
                  </button>
                  <button aria-label="更多选项" title={'本轮预算与工具 · ' + props.text.status} aria-expanded={menu === 'more'}
                    onClick={() => setMenu(menu === 'more' ? null : 'more')}><Icon name="more" /></button>
                </div>}
                <div className="ats-message-card">
                <textarea
                  ref={input}
                  rows={props.text ? 1 : 2}
                  onFocus={() => setMenu(null)}
                  aria-label="任务输入"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault()
                      proceed()
                    }
                  }}
                  placeholder={
                    props.text ? '随心输入' :
                    props.connectFirst ? '先写下任务，连接本站账户后再发送…' :
                    props.models ? '继续输入需求，或用 @ 引用文件…' : '输入需求，在经典 Agent 中确认发送…'
                  }
                />
                <div className="ats-options">
                  {props.text?.actions}
                  {!props.text?.actions && !props.connectFirst && <button className="ats-icon" disabled aria-label="添加内容" title="请在经典 Agent 中添加附件">
                    <Icon name="plus" />
                  </button>}
                  <button
                    className="ats-mode"
                    data-wb="mode" title="操作权限" data-full={props.text?.accessLabel === '完全访问' || props.text?.accessLabel === '本机终端'}
                    aria-pressed={props.text?.agent}
                    disabled={props.text?.running}
                    aria-expanded={menu === 'modes'}
                    onClick={() => props.connectFirst ? props.onConnection?.() : setMenu(menu === 'modes' ? null : 'modes')}
                  >
                    {props.text ? props.text.accessLabel ?? '对话' : <>
                      <Icon name="agent" />{props.connectFirst ? '智能体' : 'Agent'}<Icon name="down" />
                    </>}
                  </button>
                  <span className="ats-gap" />
                  {props.text ? <div style={{ display: 'contents' }} onClickCapture={() => setMenu(null)}>{props.text.picker}</div> : <button
                    className="ats-model"
                    data-wb="model"
                    aria-expanded={menu === 'models'}
                    onClick={() =>
                      props.models
                        ? setMenu(menu === 'models' ? null : 'models')
                        : (props.onConnection ?? props.onSettings)()
                    }
                  >
                    <span>{model ?? (props.onConnection ? '工作台连接' : '模型设置')}</span>
                    <Icon name="down" />
                  </button>}
                  <button
                    className="ats-send"
                    data-wb="send"
                    disabled={!props.text?.running && (!prompt.trim() || Boolean(props.text && (!props.text.label || props.text.ready === false)))}
                    onClick={props.text?.running ? props.text.onStop : proceed}
                    aria-label={props.text ? props.text.running ? '停止生成' : '发送消息' : props.connectFirst ? '保留草稿并连接' : '转至经典 Agent 确认'}
                  >
                    {props.text?.running ? <span className="ats-stop" /> : <Icon name="send" />}
                  </button>
                </div>
                </div>
                {menu === 'more' && <div className="ats-compose-more">
                  <p>{props.text?.status}</p>
                  {props.text?.consent}
                  <button onClick={() => { setMenu(null); props.onLegacy('agent') }}>打开经典 Agent</button>
                </div>}
                {menu && menu !== 'more' && (
                  <div className={menu === 'models' ? 'ats-menu' : 'ats-menu left'} data-wb="menu" data-menu={menu} key={menu}>
                    {menu === 'models' ? (
                      props.models?.map((m) => (
                        <button
                          key={m}
                          aria-pressed={m === model}
                          onClick={() => {
                            setModel(m)
                            setMenu(null)
                          }}
                        >
                          {m}
                        </button>
                      ))
                    ) : (
                      <>
                        {props.text ? <div className="ats-choices" onPointerDownCapture={event => {
                          if (!(event.target as Element).closest('button:disabled')) return
                          const reason = event.currentTarget.querySelector('.ats-access-reason')
                          reason?.scrollIntoView({ block: 'nearest' })
                          reason?.querySelector('button')?.focus({ preventScroll: true })
                        }} onClick={e => {
                          const button = (e.target as Element).closest('button')
                          if (button && !button.disabled && !button.hasAttribute('data-switch-tool')) setMenu(null)
                        }}>{menu === 'projects' ? props.text.projects : props.text.permissions}</div>
                          : <button onClick={() => { setMenu(null); props.onLegacy('agent') }}>打开经典 Agent</button>}
                      </>
                    )}
                  </div>
                )}
              </div>
              {!props.text && <div className="ats-context" data-wb="context">
                <button disabled><Icon name="shield" />{props.connectFirst ? '草稿保留在本机' : props.branch ? '默认权限' : '仅转交草稿'}</button>
                <span className="ats-gap" /><Icon name="laptop" />本地工作区
              </div>}
            </main>
            <section className="ats-right" data-wb="right" aria-label="工作区">
              <div className="ats-tabs" data-wb="tabs" role="tablist">
                {tabs.map(([id, icon, name]) => (
                  <button key={id} role="tab" data-v={id} aria-selected={panel === id} onClick={() => open(id)}>
                    <Icon name={icon} />
                    {name}
                    {id === 'changes' && !!props.changes && <span>{props.changes}</span>}
                  </button>
                ))}
                <div className="ats-gap" />
                <button
                  className="ats-icon"
                  onClick={() => setView(view === 'focus' ? 'both' : 'focus')}
                  aria-label="展开或收起工作区"
                >
                  <Icon name="expand" />
                </button>
              </div>
              <div className="ats-body" data-wb="body">
                {tabs.map(([id, , name]) => (
                  <div
                    key={id}
                    role="tabpanel"
                    aria-label={name}
                    hidden={panel !== id}
                    data-p={id}
                    className={id === 'browser' ? 'ats-live' : 'ats-extra'}
                  >
                    {renderPanel(id)}
                  </div>
                ))}
              </div>
              <div className="ats-status" data-wb="status">
                {props.branch && <b />}
                <span>{props.status[panel]}</span>
                <div className="ats-gap" />
                {!!props.changes && (
                  <button onClick={() => open('changes')}>
                    <Icon name="branch" />
                    {props.changes} 个文件已更改
                    <Icon name="right" />
                  </button>
                )}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  )
}
