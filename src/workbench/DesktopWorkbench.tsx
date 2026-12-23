import { useStore } from '../store'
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
  const profileId = useStore((s) => s.settings.activeProfileId)
  const history = useStore((s) => s.agentConversations)
  const loaded = useStore((s) => s.agentConversationsLoaded)
  const recent = [...history].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 5)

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
    <Workbench
      prompt={prompt}
      setPrompt={setPrompt}
      theme={theme === 'dark' ? 'dark' : 'light'}
      onLegacy={onLegacy}
      onSettings={onSettings}
      onContinue={openAgent}
      title="新建任务"
      project="本地工作区"
      profile={
        <>
          <span className="ats-head">
            <Icon name="agent" />
          </span>
          <div>
            艾特智绘<small>工作台开发版</small>
          </div>
        </>
      }
      projects={
        <>
          <div className="ats-label">最近的经典 Agent 会话</div>
          {recent.map((c) => (
            <button key={c.id} className="ats-n" onClick={() => openAgent(undefined, c.id)}>
              <Icon name="file" />
              <span className="truncate">{c.title}</span>
            </button>
          ))}
          {!recent.length && <div className="ats-label">{loaded ? '暂无会话' : '加载中…'}</div>}
        </>
      }
      timeline={
        <div className="ats-empty">
          <h2>今天想做什么？</h2>
          <p>写下任务，转到经典 Agent 确认后再发送。也可以直接开始创作。</p>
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
        browser: <div className="ats-empty">暂无预览。当前版本可在图片或视频创作页查看作品。</div>,
        changes: <div className="ats-empty">尚未接入项目文件。</div>,
        terminal: <LocalCheck key={profileId} profileId={profileId} />,
        library: (
          <div className="ats-empty">
            <button onClick={() => onLegacy('gallery')}>打开图库</button>
            <button onClick={() => onLegacy('video')}>查看视频</button>
          </div>
        ),
      }}
      status={{ browser: '未启动预览', changes: '未打开项目', terminal: '本地自检', library: '本地创作记录' }}
    />
  )
}
