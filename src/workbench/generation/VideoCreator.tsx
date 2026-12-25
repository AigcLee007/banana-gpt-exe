import { useStore } from '../../store'
import { canPersistDraft } from '../workspaceStore'
import { useEffect, useRef, useState } from 'react'
import { withDesktopWork } from '../../lib/desktopWorkActivity'
import { getMedia, uploadMediaFile } from '../../lib/videoDb'
import { estimateVideoCredits, formatVideoMode, formatVideoResolution, getVideoDurationSpec, normalizeVideoParams, VIDEO_MODELS, type VideoParams } from '../../lib/videoModels'
import type { VideoTaskRecord } from '../../lib/videoTypes'
import { belongsToProjectVideo, linkH3Task, markProjectVideoBound, pauseProjectVideo, reauthorizeVideoTask, resolveVideoMode, resumeProjectVideo, retryH3Save, useVideoStore } from '../../videoStore'
import { indexBoundVideo } from '../media/indexBoundVideo'
import type { H3Account } from '../runtime/contracts'
import type { CreationProps } from './types'
import './videoCreator.css'

const model = VIDEO_MODELS['MiniMax-H3']
const ratio = (value: string) => value === 'auto' ? '自适应' : value
const describe = (p: VideoParams) => `${p.duration} 秒 · ${formatVideoResolution(p.resolution)} · ${ratio(p.aspectRatio)}`
const imageTypes = ['image/png', 'image/jpeg', 'image/webp']

function Frame({ name, file, change }: { name: string, file?: File, change: (file?: File) => void }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!file) return
    const src = URL.createObjectURL(file)
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [file])
  return <div className="av-frame">
    <label>{file && url ? <img alt={`视频${name}`} src={url}/> : <span>＋ 上传{name}</span>}
      <input type="file" aria-label={`上传${name}`} accept={imageTypes.join(',')} onChange={e => {
        if (e.target.files?.[0]) change(e.target.files[0])
        e.target.value = ''
      }}/>
    </label>
    {file && <button onClick={() => change()}>移除{name}</button>}
  </div>
}

async function readFrame(scope: CreationProps, id?: string) {
  if (!id) return
  const media = await getMedia(id)
  if (!media?.workbench || media.workbench.owner !== scope.owner || media.workbench.project !== scope.project || !imageTypes.includes(media.mime)) throw Error()
  return new File([media.blob], media.filename || 'frame', { type: media.mime })
}

function Output({ row, scope }: { row: VideoTaskRecord, scope: CreationProps }) {
  const { session, task, project, owner } = scope
  const id = row.outputVideoId!
  const [file, setFile] = useState<{ url: string, filename: string }>()
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [bindFailed, setBindFailed] = useState(false)
  useEffect(() => {
    let active = true
    let url = ''
    getMedia(id).then(media => {
      if (!active) return
      if (!media?.blob.size || media.workbench?.owner !== owner || media.workbench.project !== project || !media.mime.startsWith('video/')) throw Error()
      url = URL.createObjectURL(media.blob)
      setFile({ url, filename: `H3-${id}.${media.mime === 'video/webm' ? 'webm' : 'mp4'}` })
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false; if (url) URL.revokeObjectURL(url) }
  }, [id, owner, project])
  useEffect(() => {
    if (!file || row.workbench?.bound) return
    let active = true
    setBindFailed(false)
    void withDesktopWork(async () => {
      const item = await window.workbench!.previewLocalAsset('media', id)
      if (!active) return
      if (!item) throw Error()
      await window.workbench!.bindProjectAsset(session, task, project, 'media', id, item.digest)
      await markProjectVideoBound(row.id, id)
      await indexBoundVideo({ ...item, id }).catch(() => {})
    }).catch(() => { if (active) setBindFailed(true) })
    return () => { active = false }
  }, [session, task, project, row.id, row.workbench?.bound, id, retry, file])
  return <>
    {file && <video controls preload="metadata" src={file.url} onError={() => setFailed(true)} />}
    {failed && <p role="alert">本机成片无法播放，请检查文件和格式。</p>}
    <div className="av-row">
      {file && <a href={file.url} download={file.filename}>下载视频</a>}
      {row.workbench?.bound ? <button onClick={scope.onLibrary}>已加入项目素材 · 查看</button> : !file ? null : bindFailed ?
        <button onClick={() => setRetry(n => n + 1)}>加入项目失败，重试</button> : '正在加入项目素材…'}
    </div>
  </>
}

function Job({ row, scope, reuse, busy }: { row: VideoTaskRecord, scope: CreationProps, reuse: () => void, busy: boolean }) {
  const [message, setMessage] = useState('')
  const [working, setWorking] = useState(false)
  const [remote, setRemote] = useState('')
  const pending = row.status === 'queued' || row.status === 'running'
  const resume = () => resumeProjectVideo(row.id, scope.owner, scope.project, true)
  async function repair() {
    setWorking(true)
    setMessage('')
    try {
      const bridge = window.workbench!
      if (row.receiptUnsaved) await retryH3Save(row.id)
      else if (row.submissionUncertain) {
        const id = await bridge.h3Receipt({ localId: row.id, profileId: 'workbench' }) || remote.trim()
        if (!id) return setMessage('未找到回执。请核对本站记录后填写任务 ID，避免重复计费。')
        await linkH3Task(row.id, id, bridge)
      } else {
        await reauthorizeVideoTask(row.id, bridge)
        resume()
      }
    } catch { setMessage('恢复失败，请核对连接、任务 ID 和本机存储空间。') }
    finally { setWorking(false) }
  }
  return <article>
    <div className="av-row"><strong>{formatVideoMode(row.mode)}</strong><span>{describe(row.params)}</span><time>{new Date(row.createdAt).toLocaleString()}</time></div>
    <p>{row.prompt}</p>
    {row.remoteTaskId && <small>任务 ID　{row.remoteTaskId}</small>}
    {row.outputVideoId && row.status === 'done' && <Output row={row} scope={scope}/>}
    {row.error && <p role="alert">{row.error}</p>}
    {row.submissionUncertain && <label>提交结果待确认，请勿重复提交<input aria-label="本站视频任务 ID" placeholder="本站视频任务 ID" value={remote} onChange={e => setRemote(e.target.value)}/></label>}
    <div className="av-row">
      {pending ? row.queryPaused ? <button onClick={resume}>恢复查询</button> : row.receiptUnsaved || row.submissionUncertain || row.apiProfile?.needsH3Auth ?
        <button disabled={working} onClick={repair}>{row.receiptUnsaved ? '重试保存回执' : row.submissionUncertain ? '核对回执并恢复查询' : '用当前账户重新授权查询'}</button> : <>
        <span>{row.processing ? '正在保存成片' : !row.remoteTaskId ? '正在提交' : row.status === 'queued' ? '排队中' : '生成中'} {row.progress != null && `${row.progress}%`}</span>
        <progress max="100" value={row.progress}/>
        {row.remoteTaskId && !row.processing && <>
          <button onClick={resume}>查询进度</button>
          <button onClick={() => pauseProjectVideo(row.id, scope.owner, scope.project).catch(() => setMessage('暂停状态保存失败，重启后将继续查询。'))}>暂停查询（服务端继续生成）</button>
        </>}
      </> : <button disabled={busy} onClick={reuse}>{row.status === 'done' ? '复用参数' : '调整后重试'}</button>}
    </div>
    {message && <p role="alert">{message}</p>}
  </article>
}

export function VideoCreator(props: CreationProps) {
  return <Editor key={JSON.stringify([props.session, props.project, props.task, props.launch?.nonce])} {...props}/>
}

function Editor(scope: CreationProps) {
  const { owner, session, task, project, launch } = scope
  const [prompt, setPrompt] = useState(launch?.prompt ?? '')
  const [first, setFirst] = useState(launch?.image)
  const [last, setLast] = useState<File>()
  const [params, setParams] = useState(() => normalizeVideoParams({ duration: 5 }, model.model, 't2v'))
  const [account, setAccount] = useState<H3Account>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const active = useRef(false)
  const all = useVideoStore(s => s.tasks)
  const generating = useVideoStore(s => s.isGenerating)
  const rows = all.filter(t => belongsToProjectVideo(t, owner, project))
  const mode = resolveVideoMode('create', first ? 'first' : null, last ? 'last' : null)
  const duration = getVideoDurationSpec(model.model, false, params.resolution)
  const credits = estimateVideoCredits(model.model, params.duration, params.resolution, Number(!!first) + Number(!!last), 0, params.n)
  function update(patch: Partial<VideoParams>) { setParams(normalizeVideoParams({ ...params, ...patch }, model.model, mode)) }
  useEffect(() => {
    active.current = true
    let live = true
    useVideoStore.getState().loadTasks().then(() => {
      if (!live) return
      for (const row of useVideoStore.getState().tasks) resumeProjectVideo(row.id, owner, project)
      setReady(true)
    }).catch(() => { if (live) setError('无法读取本机任务，请检查存储空间并重新打开视频创作。') })
    return () => { live = false; active.current = false }
  }, [owner, project])
  async function reuse(row: VideoTaskRecord) {
    setBusy(true)
    setError('')
    try {
      const [a, b] = await Promise.all([readFrame(scope, row.inputs.firstFrameId), readFrame(scope, row.inputs.lastFrameId)])
      setPrompt(row.prompt); setFirst(a); setLast(b); setParams(row.params)
    } catch { setError('找不到原始参考图，请重新选择。') }
    finally { setBusy(false) }
  }
  async function review() {
    if (!canPersistDraft(useStore.getState().settings, prompt)) return setError('提示词含疑似密钥，请移除后再生成。')
    setBusy(true)
    setError('')
    try {
      const frames = [first, last].filter((f): f is File => !!f)
      if (frames.some(f => !imageTypes.includes(f.type) || !f.size) || frames.reduce((n, f) => n + f.size, 0) >= 96 * 1024 * 1024) {
        return setError('请选择 PNG、JPEG 或 WebP 图片，首尾帧合计需小于 96 MiB。')
      }
      for (const frame of frames) {
        const bitmap = await createImageBitmap(frame).catch(() => null)
        if (!bitmap) return setError('无法读取图片，请更换后再试。')
        bitmap.close()
      }
      const selected = await window.workbench!.h3Account()
      await window.workbench!.listProjectAssets(session, task, 0)
      setAccount(selected)
    } catch { setError('无法确认扣费账户，请检查工作台连接和当前项目。') }
    finally { setBusy(false) }
  }
  async function submit() {
    if (!account || busy) return
    setBusy(true)
    setAccount(undefined)
    try {
      const [firstFrameId, lastFrameId] = await Promise.all([first, last].map(f => f ? uploadMediaFile(f, 'upload', { owner, project }) : null))
      await window.workbench!.listProjectAssets(session, task, 0)
      if (!active.current) return
      await useVideoStore.getState().generateVideo(account, {
        scope: { owner, project, task }, prompt, params, firstFrameId, lastFrameId, onError: setError,
      })
    } catch { setError('无法保存参考图或验证当前项目，请检查连接及磁盘空间。') }
    finally { setBusy(false) }
  }
  const locked = busy || !!account || generating
  return <section className="av-creator" aria-label="视频创作">
    <div className="av-panel">
      <h2>MiniMax H3 <span>{formatVideoMode(mode)}</span></h2>
      <fieldset disabled={locked}>
        <label>视频提示词<textarea aria-label="视频提示词" placeholder="描述场景、主体动作和镜头变化…" value={prompt} onChange={e => setPrompt(e.target.value)} maxLength={model.maxPromptChars}/></label>
        <div className="av-frames">
          <Frame name="首帧" file={first} change={f => { setFirst(f); if (!f) setLast(undefined) }}/>
          {first ? <Frame name="尾帧" file={last} change={setLast}/> : <span>添加首帧切换到图生视频，可再指定尾帧。</span>}
        </div>
        <div className="av-options">
          <label>清晰度<select value={params.resolution} onChange={e => update({ resolution: e.target.value as VideoParams['resolution'] })}>{model.resolutions.map(v => <option key={v} value={v}>{formatVideoResolution(v)}</option>)}</select></label>
          <label>时长<select value={params.duration} onChange={e => update({ duration: Number(e.target.value) })}>{Array.from({ length: duration.max - duration.min + 1 }, (_, i) => duration.min + i).map(v => <option key={v} value={v}>{v} 秒</option>)}</select></label>
          <label>画面比例<select value={params.aspectRatio} onChange={e => update({ aspectRatio: e.target.value })}>{model.aspectRatios.map(v => <option key={v} value={v}>{ratio(v)}</option>)}</select></label>
          <label>数量<select value={params.n} onChange={e => update({ n: Number(e.target.value) })}>{[1, 2, 4].map(n => <option key={n} value={n}>{n} 条</option>)}</select></label>
        </div>
      </fieldset>
      {account ? <div className="av-check" role="group" aria-label="确认视频费用">
        <strong>工作台账户 {account.mask} · 预计 {credits} 积分</strong>
        <p>{formatVideoMode(mode)} · {describe(params)} · {params.n} 条</p>
        <p>将提示词和所选图片发送至本站。以实际扣费为准，成片自动加入项目素材。</p>
        <div className="av-row"><button onClick={() => setAccount(undefined)}>返回修改</button><button className="av-primary" onClick={() => withDesktopWork(submit)}>确认扣费并生成</button></div>
      </div> : <button className="av-primary" disabled={!ready || locked || !prompt.trim() || prompt.length > model.maxPromptChars!} onClick={review}>{busy || generating ? '处理中…' : `生成视频 · 预计 ${credits} 积分`}</button>}
      {error && <p role="alert">{error}</p>}
    </div>
    <div className="av-history">
      <h2>项目视频 <span>{rows.length}</span></h2>
      {ready && !rows.length && <div className="av-empty"><strong>从一段镜头描述开始</strong><p>确认费用后可在这里查看进度、播放和下载成片。</p></div>}
      {rows.map(row => <Job key={row.id} row={row} scope={scope} busy={locked} reuse={() => reuse(row)}/>)}
    </div>
  </section>
}
