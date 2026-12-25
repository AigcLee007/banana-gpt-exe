import { useEffect } from 'react'
import { CreativePlan } from './generation/CreativePlan'
import { TaskCenter } from './generation/TaskCenter'
import { ImageQueue } from './generation/queue'
import { ProjectLibrary } from './ProjectLibrary'
import { ProjectDocuments } from './ProjectDocuments'
import { DialogueActions } from './DialogueActions'
import { decodePhoto } from './creation/photo'
import { ImageCreator } from './generation/ImageCreator'
import { VideoCreator } from './generation/VideoCreator'
import type { Launch } from './generation/types'
import './generation/hub.css'
import { Studio, type StudioHandle, type Mode } from './creation/Studio'
import { useRef, useMemo, useState } from 'react'
import { toolSessions } from './toolSessions'
import { desktopExamples } from './desktopExamples'
import { useStore } from '../store'
import { CodePreview, TextPicker, TextTimeline, type TextChoice } from './TextChat'
import { toolLabel } from './TaskRun'
import { AgentGuide, sampleTask } from './AgentGuide'
import { completedBlocks, taskAssets } from './taskAssets'
import { ProjectAssets } from './ProjectAssets'
import { TaskSnippets } from './TaskSnippets'
import { taskTitle, useTextWorkspace } from './useTextWorkspace'
import { ProjectTree } from './ProjectTree'
import { directoryChanges } from './directoryChanges'
import { CodeChanges } from './CodeChanges'
import { ApprovalDialog } from './CodeApproval'
import { useLocalCode } from './LocalCode'
import { allowRepair, CodeTerminal, CodeWorkspace, repairTemplate, useCodeReview, type CodeScope } from './CodeWorkspace'
import type { CodeGrant } from './runtime/contracts'
import { Connection } from './Connection'
import type { AppMode } from '../types'
import { Workbench } from './Workbench'
import { Icon } from './Icon'
import { LocalCheck } from './LocalCheck'
import { ToolActivity, ToolReplay, useReplay } from './ToolReplay'
import { hasExamplePreview } from './toolTimeline'
import composition from './example-composition.svg'

interface Props {
  prompt: string
  setPrompt: (value: string) => void
  onLegacy: (mode: AppMode) => void
  onSettings: () => void
}

function FolderEntries({ preview, previous }: ReturnType<typeof useTextWorkspace>['folder']) {
  const [changesOnly, setChangesOnly] = useState(false)
  if (!preview) return null
  const baseline = !preview.truncated && !previous?.truncated ? previous : undefined
  const rows = directoryChanges(preview, previous)
  const changes = rows.filter(row => row.change)
  const count = (kind: 'added' | 'removed' | 'type') => changes.filter(row => row.change === kind).length
  const filtered = changesOnly && changes.length > 0
  const limit = preview.limit === 'scan' ? '仅检查前 200 项' :
    preview.limit === 'display' ? '已达到 50 项显示上限' : '仅显示部分条目'
  return <div className="ats-dir">
    <header aria-live="polite">
      <strong>当前可见 {preview.entries.length} 项</strong>
      {preview.truncated ? limit : baseline ? `新增 ${count('added')} · 移除 ${count('removed')} · 类型变化 ${count('type')}` : '本地只读'}
      {changes.length > 0 && <button aria-pressed={filtered} onClick={() => setChangesOnly(!filtered)}>
        {filtered ? '显示全部' : '只看变化'}
      </button>}
    </header>
    {!rows.length && <p>{preview.truncated ? '已检查的条目中没有可显示的内容' : '没有可显示的条目'}</p>}
    <ul aria-label="目录预览">
      {(filtered ? changes : rows).map(entry =>
        <li key={entry.name}>
          <Icon name={entry.kind} />
          <bdi className="truncate" title={entry.name}>{entry.name}</bdi>
          {entry.change === 'removed' ? <small className="removed">移除</small> :
            entry.change === 'added' ? <small className="added">新增</small> :
            entry.change === 'type' ? <small>{entry.kind === 'folder' ? '文件 → 文件夹' : '文件夹 → 文件'}</small> :
              <small>{entry.kind === 'folder' ? '文件夹' : '文件'}</small>}
        </li>)}
    </ul>
    <footer>最多显示 50 项，过滤点开头的名称、链接及部分敏感条目。仅比较相邻两次完整预览的名称和类型。</footer>
  </div>
}

export default function DesktopWorkbench({ onLegacy, onSettings, prompt, setPrompt }: Props) {
  const studio = useRef<StudioHandle>(null)
  const [mode, setMode] = useState<Mode>()
  const theme = useStore((s) => s.settings.theme)
  const [connecting, setConnecting] = useState(false)
  const [generation, setGeneration] = useState(0)
  const profileId = useStore((s) => s.settings.activeProfileId)
  const loaded = useStore((s) => s.agentConversationsLoaded)
  const [choice, setChoice] = useState<TextChoice>()
  const workspace = useTextWorkspace(generation, prompt, setPrompt)
  const { active, login, snapshot, session, warning, folder } = workspace
  const preview = window.desktopWorkbenchPreview === true
  const connectFirst = preview && !login?.persistent
  const guide = preview && !active?.turns.length
  const openReplay = useMemo(() => window.workbench
    ? desktopExamples(window.workbench, profileId) : toolSessions(), [profileId, generation, session])
  const replayTask = JSON.stringify([active?.project, active?.id])
  const replay = useReplay(openReplay, replayTask)
  const previewReady = hasExamplePreview(replay.view)
  const project = snapshot?.projects.find(p => p.id === active?.project)
  const running = active?.turns.at(-1)?.status === 'running'
  const [previous, latest, revision, entries] = useMemo(() => {
    const turns = active?.turns.filter(turn => turn.status === 'done') ?? []
    return [completedBlocks(turns.at(-2)), completedBlocks(turns.at(-1)), turns.length, taskAssets(active?.turns ?? [])] as const
  }, [active?.turns])
  const codeKey = JSON.stringify([profileId, generation, session, replayTask, revision])
  const connect = () => { setChoice(undefined); setConnecting(true) }
  const scope = JSON.stringify([profileId, generation, session, replayTask])
  const [agentScope, setAgentScope] = useState<string>()
  const [consent, setConsent] = useState<string>()
  const [permission, setPermission] = useState<{ grant: string; code: CodeGrant }>()
  const agent = agentScope === scope
  const grant = JSON.stringify([scope, choice?.accountId, choice?.model, agent])
  const documents = agent && consent === grant
  const codeScope: CodeScope | undefined = session && active && folder.selection ? {
    session, task: active.id, selection: folder.selection, label: folder.label,
    writable: !!folder.writable, terminal: !!folder.terminal,
  } : undefined
  const review = useCodeReview(codeScope, workspace.progress, running)
  const manual = useLocalCode(codeScope, review.refresh)
  const pending = manual.progress?.approval ?? (running ? workspace.progress?.approval : undefined)
  const [reviewNonce, setReviewNonce] = useState(0)
  const code = agent && permission?.grant === grant && permission.code.selection === folder.selection ? permission.code : undefined
  const ready = !!choice && (agent ? !!choice.engine : !choice.agentOnly)
  const permitted = ready && !manual.busy && !(code && (folder.busy || !!warning))
  const repairBlocked = !allowRepair(active?.draft ?? '', codeScope, code)
  const canSend = permitted && !repairBlocked
  const canResume = permitted && allowRepair(active?.turns.at(-1)?.prompt ?? '', codeScope, code)
  const chatChoice = choice?.agentOnly ? undefined : choice
  useEffect(() => { setAgentScope(undefined) }, [scope])
  useEffect(() => { setConsent(undefined) }, [grant, mode])
  useEffect(() => { setPermission(undefined) }, [grant, mode, folder.selection])
  function submit(resume?: string) {
    if (!(resume ? canResume : canSend) || !choice || running) return
    setConsent(undefined)
    setPermission(undefined)
    void workspace.send(choice, { agent, documents, resume, code,
      onUnavailable: () => setChoice(selected => selected === choice ? undefined : selected) })
  }
  function prepareRepair() {
    if (!active || active.draft || running) return
    setAgentScope(scope)
    setPermission(undefined)
    setConsent(undefined)
    append(repairTemplate)
  }
  const [local, setLocal] = useState(false)
  const [pages, setPages] = useState<{scope:string; image?:Launch; video?:Launch}>({scope})
  const current = pages.scope === scope ? pages : { scope }
  const identity = active && session && workspace.mediaPartition ? {
    owner: workspace.mediaPartition, project: active.project, task: active.id, session,
  } : undefined
  const classic = (kind: Mode) => onLegacy(kind === 'image' ? 'gallery' : 'video')
  const queue = useMemo(()=>new ImageQueue(),[profileId,generation,session,workspace.mediaPartition])
  useEffect(()=>()=>queue.clear(),[queue])
  useEffect(()=>{
    if(snapshot) for(const job of queue.read().rows) {
      if(!snapshot.projects.some(p=>p.id===job.project&&!p.archived)||!snapshot.tasks.some(t=>t.id===job.task&&t.project===job.project&&!t.archived)) queue.cancel(job.id)
    }
  },[queue,snapshot])
  function transfer(kind:Mode, text:string, image?:File, stepId?:string, restore=false, options?:Pick<Launch,'seconds'|'count'>) {
    if (!identity) return connect()
    if (kind==='image' && current.image && !stepId && queue.read().rows.some(j=>j.task===identity.task)) {
      setLocal(false)
      setMode(kind)
      if (!restore) useStore.getState().showToast('当前任务仍有图片生成，已保留原有输入。可在图片页编辑并加入队列。')
      return
    }
    setPages({ ...current, [kind]: { prompt: text, image, nonce: crypto.randomUUID(), stepId, restore, ...options } })
    setLocal(false)
    setMode(kind)
  }
  const [target, setTarget] = useState<{kind: Mode; id: string; scope: string}>()
  function locate(kind?: Mode, id?: string) {
    setTarget(kind && id ? { kind, id, scope } : undefined)
    navigate(kind)
  }
  function navigate(next?: Mode) {
    if (next && identity && !current[next]) return transfer(next, active?.draft ?? '', undefined, undefined, true)
    setLocal(!identity)
    setMode(next)
  }
  function edit(next?: Mode) { setLocal(true); setMode(next) }
  const ai = identity && !local ? mode : undefined
  const latestScope = useRef(scope)
  latestScope.current = scope
  async function editResult(file: File) {
    try {
      const bitmap = await decodePhoto(file)
      if (latestScope.current === scope && studio.current) studio.current.openPhoto(bitmap)
      else bitmap.close()
    } catch { useStore.getState().showToast('无法打开原图，请检查图片格式和大小。') }
  }
  function append(text: string) {
    if (!active) return
    workspace.draft(active.draft ? `${active.draft}\n${text}` : text)
    document.querySelector<HTMLTextAreaElement>('#atstudio [data-wb="compose"] textarea')?.focus()
  }
  function create(project: string, name?: string) {
    setChoice(undefined)
    navigate(undefined)
    workspace.create(project, name)
  }

  function openAgent(draft?: string) {
    if (!loaded) {
      useStore.getState().showToast('会话加载中，请稍后重试')
      return
    }
    onLegacy('agent')
    const state = useStore.getState()
    if (state.appMode !== 'agent') return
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
              if (clearDraft) setPrompt('')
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
        modal={session && active && pending && <ApprovalDialog
          key={pending.approvalId} session={session} task={active.id}
          step={pending.local ? undefined : workspace.progress?.plan.find(item => item.status === 'in_progress')?.step}
          action={pending} stop={pending.local ? manual.stop : workspace.stop} />}
        layoutKey={identity && 'atstudio.layout.v1:' + JSON.stringify([identity.owner, identity.project])}
        resumeKey={identity && 'atstudio.recent.v1:' + JSON.stringify([identity.owner, identity.project, identity.task])}
        mode={mode}
        navigate={navigate}
        decorations={identity && active && snapshot && <>
          <CreativePlan selectModel={setChoice} connect={connect} key={'plan'+scope} identity={identity} choice={chatChoice} queue={queue} draft={active.draft}
            launch={(step,file)=>transfer(step.tool,step.prompt,file,step.id,false,{count:step.count,seconds:step.seconds})} />
          <TaskCenter key={'tasks'+scope} identity={identity} data={snapshot} queue={queue} navigate={locate} stop={workspace.stop}
            select={id=>{ setChoice(undefined); workspace.select(id) }} />
        </>}
        editor={open => {
          const shared = { choice: chatChoice, onEdit: editResult, onVideo: (file:File, text:string) => transfer('video',text,file), onLibrary: () => open('library') }
          return <>
            <Studio ref={studio} key={scope} identity={identity} sendFrame={identity ? transfer : undefined} mode={ai ? undefined : mode} navigate={edit} generate={kind => identity ? navigate(kind) : connect()}
              draft={active?.draft ?? prompt} classic={classic} />
            {ai && <header className="ats-generator-nav">
              <button onClick={() => navigate()}>← 返回工作台</button>
              <strong>AI {ai === 'image' ? '图片' : '视频'}创作</strong>
              <button onClick={() => navigate(ai === 'image' ? 'video' : 'image')}>{ai === 'image' ? '转到视频' : '转到图片'}</button>
              <button onClick={() => edit(ai)}>本机编辑</button>
              <button onClick={() => classic(ai)}>经典{ai === 'image' ? '图片' : '视频'}编辑器</button>
            </header>}
            {identity && current.image && <div className="ats-generator" hidden={ai !== 'image'}>
              <ImageCreator key={current.image.nonce} queue={queue} activePage={ai==='image'} {...identity} {...shared} locate={target?.scope===scope && target.kind==='image' ? target : undefined} launch={current.image} />
            </div>}
            {identity && current.video && <div className="ats-generator" hidden={ai !== 'video'}>
              <VideoCreator activePage={ai==='video'} key={current.video.nonce} {...identity} {...shared} locate={target?.scope===scope && target.kind==='video' ? target : undefined} launch={current.video} />
            </div>}
          </>
        }}
        onConnection={window.workbench ? connect : undefined}
        connectFirst={connectFirst}
        onNew={active ? () => create(active.project) : undefined}
        text={login?.persistent ? {
          actions: identity && <DialogueActions key={scope} draft={active?.draft ?? ''} append={append} create={transfer} />,
          label: choice?.label,
          running,
          agent, ready: canSend,
          onMode: enabled => setAgentScope(enabled ? scope : undefined),
          consent: (agent || choice?.agentOnly || repairBlocked) && !running && <div className="ats-tool-consent">
            {!agent && repairBlocked ? null : !ready ? <strong role="status">{choice?.agentOnly ? '该模型仅支持智能体，请切换模式。'
              : choice?.coreUnavailable ? 'Codex 核心未就绪，请检查安装或选择其他模型。'
              : choice ? '该模型仅支持对话，请切换模型或改用对话。' : '请选择支持工具的模型。'}</strong> : <>
              <strong>{toolLabel(choice!.protocol, choice!.engine)}{choice!.preview ? ' · 预览' : ''}</strong>
              <span>最多 {code ? 17 : 9} 次模型请求，按次计费。切换任务将暂停。</span>
              <label><input type="checkbox" checked={documents}
                onChange={e => setConsent(e.target.checked ? grant : undefined)} />仅本轮允许向模型发送本项目文字资料</label>
            </>}
            {repairBlocked && <strong role="status">测试修复草稿尚未授权。请在智能体中选择目录和「编程执行 · 逐次确认」，或改写草稿。</strong>}
            {agent && <div className="ats-code-access">
              <Icon name="code" />
              {codeScope ? <>
                <bdi className="truncate" title={folder.label}>{folder.label}</bdi>
                <select aria-label="本轮目录权限" value={code?.access ?? ''} disabled={!ready || folder.busy}
                  onChange={event => {
                    const access = event.target.value
                    setPermission(access === 'read' || access === 'edit' ?
                      { grant, code: { selection: codeScope.selection, access } } : undefined)
                  }}>
                  <option value="">本轮不发送目录</option>
                  <option value="read">只读分析</option>
                  {(codeScope.writable || codeScope.terminal) && <option value="edit">编程执行 · 逐次确认</option>}
                </select>
                {code && <p>允许本轮向模型发送相对路径、项目文字和 Git 差异{code.access === 'edit' ? '及命令输出。写入和运行前逐次确认。' : '。禁止写入和执行。'}
                  请确认项目不含私人信息。</p>}
              </> : <>
                <button disabled={folder.busy || !!warning} onClick={() => void workspace.changeFolder()}>
                  <Icon name="folder" />{folder.busy ? '选择中…' : '选择编程目录'}
                </button><span>可只读分析，或逐次确认写入和执行</span>
              </>}
              {folder.error && <p role="alert">{folder.error}</p>}
            </div>}
          </div>,
          status: manual.busy ? '正在处理本机操作，暂不能发送' : choice ? `${choice.mask} 扣费 · 发送本任务文字历史` : '请选择账户和模型',
          picker: session
            ? <TextPicker running={running} key={active?.id} session={session} choice={choice} select={setChoice} connect={connect} />
            : <button className="ats-model" onClick={connect}>检查连接</button>,
          onStop: workspace.stop,
        } : undefined}
        prompt={active?.draft ?? prompt}
        setPrompt={active ? workspace.draft : setPrompt}
        theme={theme === 'dark' ? 'dark' : 'light'}
        onLegacy={onLegacy}
        onSettings={onSettings}
        onContinue={login?.persistent ? () => submit() : connectFirst ? connect : openAgent}
        title={active ? taskTitle(active) : '新建任务'}
        project={project?.name ?? '本地工作区'}
        folder={active ? folder.label : undefined}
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
        projects={snapshot && <ProjectTree key={session} data={snapshot} create={create} rename={workspace.rename} projectAction={(id, action) => {
          if (action === 'restore' || (action === 'archive' && active?.project === id)) setChoice(undefined)
          navigate(undefined)
          workspace.projectAction(id, action)
        }} archive={(id, archived) => {
          if (!archived || active?.id === id) setChoice(undefined)
          navigate(undefined)
          workspace.archive(id, archived)
        }} select={id => {
          navigate(undefined)
          if (active?.id === id) return
          workspace.select(id)
          setChoice(undefined)
        }} />}
        timeline={open => <>
          {replay.view && <ToolActivity key={replayTask} view={replay.view} locate={id => {
            open('terminal')
            replay.locate(id)
          }} />}
          {warning && <p className="ats-save-warning" role="alert">{warning}</p>}
          {workspace.waitBeforeDowngrade && <p className="ats-version-note" role="status">
            旧版客户端可能无法读取正在保存的回复。请等所有任务结束并保存成功后再切换版本。
          </p>}
          {active?.turns.length ? <TextTimeline key={active.id} conversation={active} onCreate={transfer} onReuse={append}
            progress={workspace.progress} timeline={workspace.timeline} onResume={canResume && !running ? submit : undefined}
            openCode={panel => {
              open(panel)
              if (panel === 'changes') setReviewNonce(n => n + 1)
              void review.refresh()
            }}
            resumeLabel={canResume ? `${choice!.label} · ${agent ? '智能体' : '对话'}${documents ? ' · 允许查阅资料' : ''}${
              code ? ` · ${folder.label} ${code.access === 'read' ? '只读分析' : '编程执行'}` : ''}` : undefined}
          /> : <div className="ats-empty">
            <h2>{connectFirst ? '开始使用工作台智能体' : '今天想做什么？'}</h2>
            <p>{session && active ? '选一个模型开始对话，或直接打开编程项目。本机操作无需选择模型。'
              : login?.persistent ? '选择模型开始对话，或切换到智能体分步完成任务。'
              : connectFirst ? '用一个本站 API Key 连接已授权的模型。'
              : '连接本站账户后可直接对话，或将草稿转到经典 Agent。'}</p>
            {connectFirst && <div><button className="ats-agent-start" onClick={connect}>
              <Icon name="agent" />连接本站 API Key
            </button></div>}
            {session && active && <button disabled={folder.busy || manual.busy || (!codeScope && !!warning)} onClick={() => {
              open('changes')
              if (!codeScope) void workspace.changeFolder()
              else void review.refresh()
            }}>
              <Icon name="code" />{codeScope ? '查看编程项目' : '打开编程项目'}
            </button>}
            <button onClick={() => navigate('image')}>
              <Icon name="image" />
              图片创作
            </button>
            <button onClick={() => navigate('video')}>
              <Icon name="video" />
              视频创作
            </button>
          </div>}
        </>}
        panels={{
          browser: latest.length ? <CodePreview key={codeKey} blocks={latest} /> : guide
            ? <AgentGuide connected={!!active} hasDraft={!!active?.draft} useExample={() => {
              if (!active || active.draft) return
              setAgentScope(scope)
              setConsent(undefined)
              append(sampleTask)
            }} /> :
            <div className="ats-empty">回复中的代码块会在这里预览。</div>,
          changes: active ? <>
          <section className="ats-folder-panel" aria-label="项目目录">
            <div className="ats-folder-heading">
              <Icon name={folder.label ? 'fopen' : 'folder'} />
              <div><small>{project?.name} · 当前任务</small>
                <h2>{folder.label || '选择项目目录'}</h2></div>
            </div>
            <p>{folder.label ? `在「浏览文件」查看代码${codeScope?.terminal ? '，在「终端」运行测试' : ''}。向模型发送项目内容需单独授权。切换任务或离开工作台后解除绑定。` :
              '选择项目文件夹，在本机查看文件和 Git 差异。需要智能体分析或修复时，再选择工具模型并授权本轮操作。'}</p>
            <div className="ats-folder-buttons">
              {folder.label && <button disabled={folder.busy || !!warning} onClick={() => void workspace.previewFolder()}>
                <Icon name={folder.preview ? 'refresh' : 'folder'} />{folder.preview ? '刷新预览' : '预览目录'}
              </button>}
              <button disabled={folder.busy || !!warning || running || manual.busy} onClick={() => void workspace.changeFolder()}>
                {folder.busy ? '处理中…' : folder.label ? '更换目录' : '选择文件夹'}
              </button>
              {folder.label && <button disabled={folder.busy} onClick={() => void workspace.changeFolder(true)}>解除绑定</button>}
            </div>
            {folder.error && <p role="alert">{folder.error}</p>}
            {folder.preview && <FolderEntries {...folder} />}
          </section>
          {codeScope && <CodeWorkspace key={codeScope.selection} scope={codeScope} review={review} manual={manual}
            progress={workspace.progress} running={running} timeline={workspace.timeline} reviewNonce={reviewNonce} />}
          {!!previous.length && !!latest.length &&
            <CodeChanges key={codeKey} previous={previous} latest={latest} />}
          </> : <div className="ats-empty">连接并保存工作台账户后可选择项目目录。</div>,
          terminal: <div className="ats-diagnostics">
            {codeScope && <CodeTerminal key={codeScope.selection} scope={codeScope} review={review} manual={manual}
              progress={workspace.progress} running={running} stop={workspace.stop}
              draft={!active?.draft ? prepareRepair : undefined} />}
            {!codeScope && active && <div className="ats-code-workspace ats-code-terminal"><h3><Icon name="term" />项目终端</h3>
              <p>在「变更」选择目录，或重新选择原目录查看本任务的命令记录。</p>
              <button className="ats-code-template" disabled={folder.busy || running} onClick={() => void workspace.changeFolder()}>
                <Icon name="folder" />选择终端目录</button></div>}
            <LocalCheck key={JSON.stringify([profileId, generation])} profileId={profileId} />
            <ToolReplay key={JSON.stringify([profileId, generation, session, replayTask])} {...replay} />
          </div>,
          library: (locate, visible) => (
            <div className="ats-empty ats-library">
              {visible && session && active && window.workbench && <ProjectLibrary key={scope} owner={workspace.mediaPartition} project={active.project}>
              <ProjectDocuments key={'docs'+scope} session={session} task={active.id} project={active.project} append={append} create={transfer} />
              <ProjectAssets create={transfer} editPhoto={image => {
                if (studio.current) studio.current.openPhoto(image)
                else image.close()
              }} key={JSON.stringify([profileId, generation, session, replayTask])}
                session={session} task={active.id} projectId={active.project} />
              </ProjectLibrary>}
              {previewReady ? <figure className="ats-composition">
                <img src={composition} alt="离线示例构图：晨雾中的群山与飞鸟" width="480" height="270" />
                <figcaption>构图预览 · 480 × 270</figcaption>
                <p>当前任务的离线示例，未写入图库。</p>
              </figure> : <p>暂无示例素材。在终端完成工具回放后，可在这里查看构图。</p>}
              <TaskSnippets key={codeKey} entries={entries} locate={locate} />
              <button onClick={() => navigate('image')}>进入图片创作</button>
              <button onClick={() => navigate('video')}>进入视频创作</button>
            </div>
          ),
        }}
        status={{ browser: latest.length ? '回复代码块 · 仅作预览' : guide ? '智能体体验版 · 数据保存在独立目录' : '暂无预览',
          changes: codeScope ? codeScope.writable ? '本机审阅 · 写入前逐次确认' : '目录已绑定 · 仅支持读取' : '未绑定目录',
          terminal: codeScope ? codeScope.terminal ? '隔离终端 · 临时副本' : '当前环境不支持隔离终端' : '本地自检与离线回放',
          library: `本任务 · ${previewReady ? 1 : 0} 张示例构图 · ${entries.length} 段代码` }}
      />
    </>
  )
}
