import { useEffect, useState } from 'react'
import { getActiveAgentRounds, stopAgentResponse, submitWorkbenchText, useStore } from '../store'
import { CodePreview, firstCodeBlock, TextPicker, TextTimeline, type TextChoice } from './TextChat'
import type { StoredConnection } from './runtime/contracts'
import { Connection } from './Connection'
import type { AppMode } from '../types'
import { Workbench } from './Workbench'
import { Icon } from './Icon'
import { LocalCheck } from './LocalCheck'

interface Props {
  prompt: string
  setPrompt: (value: string) => void
  onLegacy: (mode: AppMode) => void
  onSettings: () => void
}

export default function DesktopWorkbench({ onLegacy, onSettings, prompt, setPrompt }: Props) {
  const theme = useStore((s) => s.settings.theme)
  const [connecting, setConnecting] = useState(false)
  const [generation, setGeneration] = useState(0)
  const profileId = useStore((s) => s.settings.activeProfileId)
  const history = useStore((s) => s.agentConversations)
  const loaded = useStore((s) => s.agentConversationsLoaded)
  const [login, setLogin] = useState<StoredConnection | null>(null)
  const [choice, setChoice] = useState<TextChoice>()
  const [thread, setThread] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(true)
  const recent = [...history].sort((a, b) => b.updatedAt - a.updatedAt)
  const chats = recent.filter(c => c.rounds.length && c.rounds.every(r => r.workbenchText))
  const active = chats.find(c => c.id === thread)
  const running = Boolean(active?.rounds.some(r => r.status === 'running'))
  const completed = active && getActiveAgentRounds(active).reverse().find(r => r.status === 'done')
  const reply = completed && active?.messages.find(m => m.id === completed.assistantMessageId)?.content
  const code = firstCodeBlock(reply)
  const connect = () => { setChoice(undefined); setConnecting(true) }
  useEffect(() => {
    if (connecting || !window.workbench) return
    let active = true
    void window.workbench.connectionStatus().then(value => {
      if (active) setLogin(value)
    }, () => { if (active) setLogin(null) })
    return () => { active = false }
  }, [connecting])

  function send(text: string) {
    if (!choice || running) return
    const id = submitWorkbenchText(thread, text, choice.accountId, choice.model)
    if (!id) return useStore.getState().showToast('会话暂不可用，请新建任务或稍后重试。', 'error')
    setThread(id)
    setPrompt('')
  }

  function openAgent(draft?: string, id?: string) {
    if (!loaded) {
      useStore.getState().showToast('会话加载中，请稍后重试')
      return
    }
    onLegacy('agent')
    const state = useStore.getState()
    if (state.appMode !== 'agent') return
    if (id) state.setActiveAgentConversationId(id)
    if (draft) {
      state.createAgentDraft(draft)
      setPrompt('')
    }
  }

  return (
    <>
      {connecting && window.workbench && (
        <div style={{ colorScheme: theme === 'dark' ? 'dark' : 'light' }}>
          <Connection
            bridge={window.workbench}
            onClose={() => setConnecting(false)}
            onChange={(clearDraft) => {
              if (clearDraft) { setPrompt(''); setThread(null) }
              try {
                localStorage.removeItem('workbench:local:virtual:diagnostics:' + (profileId ?? 'default'))
              } catch {
                /* Storage may be disabled. The main process also enforces ownership. */
              }
              setGeneration((value) => value + 1)
            }}
          />
        </div>
      )}
      <Workbench
        onConnection={window.workbench ? connect : undefined}
        onNew={() => { setThread(null); setChoice(undefined) }}
        text={login?.persistent || active ? {
          label: choice?.label,
          running,
          status: choice ? `${choice.mask} 扣费 · 仅发送分支文字` : '仅文本 · 请选择账户和模型',
          picker: login?.persistent
            ? <TextPicker choice={choice} select={setChoice} connect={connect} />
            : <button className="ats-model" onClick={connect}>连接账户</button>,
          onStop: () => stopAgentResponse(active!.id),
        } : undefined}
        prompt={prompt}
        setPrompt={setPrompt}
        theme={theme === 'dark' ? 'dark' : 'light'}
        onLegacy={onLegacy}
        onSettings={onSettings}
        onContinue={login?.persistent || active ? send : openAgent}
        title={active?.title ?? '新建任务'}
        project="本地工作区"
        profile={
          <>
            <span className="ats-head">
              <Icon name="agent" />
            </span>
            <button className="ats-login" aria-label={login?.persistent ? '工作台连接' : '账户设置'} onClick={window.workbench ? connect : onSettings}>
              艾特智绘<small>{login ? <><b />{login.persistent ? 'API 已保存' : '临时连接'}</> : 'API 未连接'}</small>
            </button>
          </>
        }
        projects={
          <>
            <div className="ats-label">项目</div>
            <button className="ats-n" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              <Icon name={expanded ? 'fopen' : 'folder'} />本地工作区<Icon name={expanded ? 'down' : 'right'} />
            </button>
            {expanded && <div className="ats-pages">
              {chats.map(c => <button key={c.id} aria-current={c.id === thread ? 'page' : undefined}
                onClick={() => {
                  if (thread === c.id) return
                  if (prompt.trim()) return useStore.getState().showToast('请先处理当前草稿，再切换任务。', 'info')
                  setThread(c.id)
                  setChoice(undefined)
                }}>
                {thread === c.id && <span />}<div className="truncate">{c.title}</div>
              </button>)}
            </div>}
            {recent.some(c => !c.rounds.some(r => r.workbenchText)) && <div className="ats-label">最近任务</div>}
            {recent.filter(c => !c.rounds.some(r => r.workbenchText)).slice(0, 5).map((c) => (
              <button key={c.id} className="ats-n" onClick={() => openAgent(undefined, c.id)}>
                <Icon name="file" />
                <span className="truncate">{c.title}</span>
              </button>
            ))}
            {!recent.length && <div className="ats-label">{loaded ? '暂无会话' : '加载中…'}</div>}
          </>
        }
        timeline={
          active ? <TextTimeline key={active.id} conversation={active} /> : <div className="ats-empty">
            <h2>今天想做什么？</h2>
            <p>{login?.persistent ? '选择文本模型，在工作台开始对话。' : '连接本站账户后可直接对话，或将草稿转到经典 Agent。'}</p>
            <button onClick={() => onLegacy('gallery')}>
              <Icon name="image" />
              图片创作
            </button>
            <button onClick={() => onLegacy('video')}>
              <Icon name="video" />
              视频创作
            </button>
          </div>
        }
        panels={{
          browser: code ? <CodePreview key={completed?.id} language={code.language} content={code.content} /> :
            <div className="ats-empty">回复中的代码块会在这里预览。</div>,
          changes: <div className="ats-empty">尚未接入项目文件。</div>,
          terminal: <LocalCheck key={JSON.stringify([profileId, generation])} profileId={profileId} />,
          library: (
            <div className="ats-empty">
              <button onClick={() => onLegacy('gallery')}>打开图库</button>
              <button onClick={() => onLegacy('video')}>查看视频</button>
            </div>
          ),
        }}
        status={{ browser: code ? '代码预览 · 未写入文件，未执行' : '暂无预览', changes: '未打开项目', terminal: '本地自检', library: '本地创作记录' }}
      />
    </>
  )
}
