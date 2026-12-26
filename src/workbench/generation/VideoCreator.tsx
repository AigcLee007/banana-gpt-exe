import { useApproval } from './approval'
import { PromptAssistant } from './PromptAssistant'
import { useStore } from '../../store'
import { canPersistDraft } from '../workspaceStore'
import { useEffect, useRef, useState } from 'react'
import { withDesktopWork } from '../../lib/desktopWorkActivity'
import { getMedia, uploadMediaFile } from '../../lib/videoDb'
import { getSelectableVideoModels, workbenchVideoModel, estimateVideoCredits, formatVideoMode, formatVideoResolution, getVideoDurationSpec, normalizeVideoParams, VIDEO_MODELS, type VideoParams } from '../../lib/videoModels'
import type { VideoTaskRecord } from '../../lib/videoTypes'
import { belongsToProjectVideo, linkH3Task, markProjectVideoBound, pauseProjectVideo, reauthorizeVideoTask, resolveVideoMode, resumeProjectVideo, retryH3Save, useVideoStore } from '../../videoStore'
import { indexBoundVideo } from '../media/indexBoundVideo'
import type { H3Account } from '../runtime/contracts'
import type { CreationProps } from './types'
import { useCreationDraft } from './drafts'
import { checkReferences, currentFrame, imageTypes, referenceAccept, type VideoReference } from './videoReferences'
import './videoCreator.css'

const models = getSelectableVideoModels().filter(item => workbenchVideoModel(item.model))
const ratio = (value: string) => value === 'auto' ? '自适应' : value
const describe = (p: VideoParams) => `${p.duration} 秒 · ${formatVideoResolution(p.resolution)} · ${ratio(p.aspectRatio)}`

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

async function readInput(scope: CreationProps, id: string, type = 'image') {
  const media = await getMedia(id)
  if (!media?.workbench || media.workbench.owner !== scope.owner || media.workbench.project !== scope.project || !media.mime.startsWith(`${type}/`)) throw Error()
  return new File([media.blob], media.filename || 'frame', { type: media.mime })
}

type JobProps = { row: VideoTaskRecord, scope: CreationProps, busy: boolean, capture: (video: HTMLVideoElement) => void }

function Output({ row, scope, busy, capture }: JobProps) {
  const { session, task, project, owner } = scope
  const video = useRef<HTMLVideoElement>(null)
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
      setFile({ url, filename: `${row.adapter}-${id}.${media.mime === 'video/webm' ? 'webm' : 'mp4'}` })
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false; if (url) URL.revokeObjectURL(url) }
  }, [id, owner, project, row.adapter])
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
    {file && <video ref={video} controls preload="metadata" src={file.url} onError={() => setFailed(true)} />}
    {failed && <p role="alert">本机成片无法播放，请检查文件和格式。</p>}
    <div className="av-row">
      {file && <a href={file.url} download={file.filename}>下载视频</a>}
      {file && !failed && <button disabled={busy} onClick={() => video.current && capture(video.current)}>截当前帧作首帧</button>}
      {row.workbench?.bound ? <button onClick={scope.onLibrary}>已加入项目素材 · 查看</button> : !file ? null : bindFailed ?
        <button onClick={() => setRetry(n => n + 1)}>加入项目失败，重试</button> : '正在加入项目素材…'}
    </div>
  </>
}

function Job({ row, scope, reuse, busy, capture }: JobProps & { reuse: () => void }) {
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
  return <article tabIndex={-1} id={`video-${row.id}`}>
    <div className="av-row"><strong>{workbenchVideoModel(row.model)?.displayName} · {formatVideoMode(row.mode)}</strong><span>{describe(row.params)}</span><time>{new Date(row.createdAt).toLocaleString()}</time></div>
    <p>{row.prompt}</p>
    {row.remoteTaskId && <small>任务 ID　{row.remoteTaskId}</small>}
    {row.outputVideoId && row.status === 'done' && <Output row={row} scope={scope} busy={busy} capture={capture}/>}
    {row.error && <p role="alert">{row.error}</p>}
    {row.submissionUncertain && <label>提交结果待确认，请勿重复提交<input aria-label="本站视频任务 ID" placeholder="本站视频任务 ID" value={remote} onChange={e => setRemote(e.target.value)}/></label>}
    <div className="av-row">
      <button aria-pressed={!!row.isFavorite} onClick={() => useVideoStore.getState().setTasksFavorite([row.id], !row.isFavorite)
        .catch(() => setMessage('收藏状态保存失败，请重试。'))}>{row.isFavorite ? '取消收藏' : '收藏'}</button>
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

type VideoCreatorProps = CreationProps & { activePage?: boolean }
export function VideoCreator(props: VideoCreatorProps) {
  return <Editor key={JSON.stringify([props.owner, props.session, props.project, props.task, props.launch?.nonce])} {...props}/>
}

function Editor(scope: VideoCreatorProps) {
  const { owner, session, task, project, launch } = scope
  const [prompt, setPrompt] = useState(launch?.prompt ?? '')
  const inputVideo=launch?.image?.type.startsWith('video/')?launch.image:undefined
  const [first, setFirst] = useState(inputVideo?undefined:launch?.image)
  const [last, setLast] = useState<File>()
  const [multi, setMulti] = useState(!!inputVideo)
  const [refs, setRefs] = useState<VideoReference[]>([])
  const [query, setQuery] = useState('')
  const [favorites, setFavorites] = useState(false)
  const [missing, setMissing] = useState(false)
  const [model, setModel] = useState(VIDEO_MODELS['MiniMax-H3'])
  const [allowPublicUpload, setAllowPublicUpload] = useState(false)
  const publicUpload = !!model.referenceUpload && (multi ? !!refs.length : !!first)
  const limit = model.maxPromptChars ?? 7000
  const [params, setParams] = useState(() => normalizeVideoParams({ duration: Number.isInteger(launch?.seconds) ? launch!.seconds! : 5 }, model.model, launch?.image ? 'i2v' : 't2v'))
  useCreationDraft(scope, 'video', { model: model.adapter === 'h3' ? undefined : model.model, prompt, params, multi, hasFiles: missing || (multi ? !!refs.length : !!first) }, saved => {
    if (typeof saved.prompt !== 'string' || !Number.isFinite(saved.params?.duration) || !canPersistDraft(useStore.getState().settings, saved.prompt)) return
    const restored = workbenchVideoModel(saved.model ?? 'MiniMax-H3')
    if (!restored) return
    setModel(restored)
    setPrompt(saved.prompt)
    setMulti(saved.multi === true && !!restored.modes.ref2v)
    setMissing(saved.hasFiles === true)
    setParams(normalizeVideoParams(saved.params, restored.model, saved.multi ? 'ref2v' : 't2v'))
  })
  const [account, setAccount] = useState<H3Account>()
  const reviewVersion = useRef(0)
  useEffect(() => {
    if (scope.activePage === false) {
      reviewVersion.current++
      setAccount(undefined)
    }
  }, [scope.activePage])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const active = useRef(false)
  const all = useVideoStore(s => s.tasks)
  const generating = useVideoStore(s => s.isGenerating)
  const rows = all.filter(t => belongsToProjectVideo(t, owner, project))
  const visible = new Set(rows.filter(row => (!favorites || row.isFavorite) &&
    [row.model, row.prompt, row.remoteTaskId, formatVideoMode(row.mode)].join(' ').toLowerCase().includes(query.trim().toLowerCase())))
  const mode = resolveVideoMode(multi ? 'reference' : 'create', first ? 'first' : null, last ? 'last' : null)
  const seconds = multi ? refs.reduce((sum, item) => sum + (item.type === 'video' ? item.seconds : 0), 0) : 0
  const images = multi ? refs.filter(item => item.type === 'image').length : Number(!!first) + Number(!!last)
  const duration = getVideoDurationSpec(model.model, seconds > 0, params.resolution)
  const credits = estimateVideoCredits(model.model, params.duration, params.resolution, images, seconds, params.n)
  const risks=rows.filter(row=>row.model===model.model && row.prompt===prompt && (row.submissionUncertain || row.receiptUnsaved || ['queued','running'].includes(row.status)))
  const approval=useApproval([model.model,prompt,params,credits,mode,first,last,refs,risks.map(r=>r.id).join(',')],credits)
  function selectModel(id: string) {
    const next = workbenchVideoModel(id)
    if (!next) return
    setModel(next)
    setParams(normalizeVideoParams({}, id, 't2v'))
    setMulti(false)
    setRefs([])
    if (!next.modes.flf2v) setLast(undefined)
    setError('')
  }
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
  useEffect(() => {
    if (!scope.locate || !ready) return
    setQuery('')
    setFavorites(false)
    const frame = requestAnimationFrame(() => document.getElementById(`video-${scope.locate?.id}`)?.focus())
    return () => cancelAnimationFrame(frame)
  }, [scope.locate, ready])
  async function capture(video: HTMLVideoElement) {
    setBusy(true)
    setError('')
    try {
      setFirst(await currentFrame(video))
      setMulti(false)
      setMissing(false)
    } catch { setError('请先播放视频，停在需要的画面后再截帧。') }
    finally { setBusy(false) }
  }
  async function append(files: File[]) {
    setBusy(true)
    setError('')
    try {
      setRefs(await checkReferences([...refs.map(item => item.file), ...files], model))
      setMissing(false)
    } catch (error) { setError(error instanceof Error ? error.message : '无法读取参考素材。') }
    finally { setBusy(false) }
  }
  useEffect(()=>{if(inputVideo) void append([inputVideo])},[inputVideo])
  async function reuse(row: VideoTaskRecord) {
    setBusy(true)
    setError('')
    try {
      const selected = workbenchVideoModel(row.model)
      if (!selected) return setError('该模型已停用。')
      const reference = row.mode === 'ref2v'
      const { firstFrameId, lastFrameId, refItems } = row.inputs
      const files = reference ? await checkReferences(await Promise.all((refItems ?? []).map(item => readInput(scope, item.id, item.type))), selected) : []
      const a = firstFrameId && !reference ? await readInput(scope, firstFrameId) : undefined
      const b = lastFrameId && !reference ? await readInput(scope, lastFrameId) : undefined
      setModel(selected)
      setPrompt(row.prompt); setFirst(a); setLast(b); setParams(normalizeVideoParams(row.params, selected.model, row.mode))
      setRefs(files); setMulti(reference); setMissing(false)
    } catch { setError('找不到原始参考素材，请重新选择。') }
    finally { setBusy(false) }
  }
  async function review() {
    approval.review()
    setAllowPublicUpload(false)
    const version = reviewVersion.current
    if (!canPersistDraft(useStore.getState().settings, prompt)) return setError('提示词含疑似密钥，请移除后再生成。')
    setBusy(true)
    setError('')
    try {
      const frames = multi ? [] : [first, last].filter((f): f is File => !!f)
      if (frames.some(f => !imageTypes.includes(f.type) || !f.size) || frames.reduce((n, f) => n + f.size, 0) >= 96 * 1024 * 1024) {
        return setError('请选择 PNG、JPEG 或 WebP 图片，首尾帧合计需小于 96 MiB。')
      }
      if (model.referenceUpload && frames.some(file => file.size > 50 * 1024 * 1024)) return setError('单个临时公开上传素材不能超过 50 MiB。')
      if (model.adapter === 'omni' && multi && refs.reduce((sum, item) => sum + item.file.size, 0) >= 96 * 1024 * 1024) return setError('Omni 参考图合计需小于 96 MiB。')
      for (const frame of frames) {
        const bitmap = await createImageBitmap(frame).catch(() => null)
        if (!bitmap) return setError('无法读取图片，请更换后再试。')
        bitmap.close()
      }
      const selected = await window.workbench!.h3Account()
      await window.workbench!.listProjectAssets(session, task, 0)
      if (version === reviewVersion.current && active.current) setAccount(selected)
    } catch { setError('无法确认扣费账户，请检查工作台连接和当前项目。') }
    finally { setBusy(false) }
  }
  async function submit() {
    if (!account || busy || (publicUpload && !allowPublicUpload) || scope.activePage === false) return
    if ((risks.length && !approval.ack) || !approval.take()) {
      setAccount(undefined);setError('连接、任务或报价已变化，请重新核对。');return
    }
    setBusy(true)
    setAccount(undefined)
    try {
      const [firstFrameId, lastFrameId] = await Promise.all([first, last].map(f => !multi && f ? uploadMediaFile(f, 'upload', { owner, project }) : null))
      const references = multi ? await Promise.all(refs.map(async item => ({
        type: item.type, id: await uploadMediaFile(item.file, 'upload', { owner, project }),
      }))) : undefined
      await window.workbench!.listProjectAssets(session, task, 0)
      if (!active.current) return
      await useVideoStore.getState().generateVideo(account, {
        model: model.model, allowPublicUpload: publicUpload && allowPublicUpload,
        scope: { owner, project, task, stepId: launch?.stepId }, prompt, params, firstFrameId, lastFrameId, references, referenceSeconds: seconds, onError: setError,
      })
    } catch { setError('无法保存参考素材或验证当前项目，请检查连接及磁盘空间。') }
    finally { setBusy(false) }
  }
  const locked = busy || !!account || generating
  return <section className="av-creator" aria-label="视频创作">
    <div className="av-panel">
      <h2>视频创作 <span>{formatVideoMode(mode)}</span></h2>
      <fieldset disabled={locked}>
        <label>视频模型<select aria-label="视频模型" value={model.model} onChange={event => selectModel(event.target.value)}>
          {models.map(item => <option key={item.model} value={item.model}>{item.displayName}</option>)}
        </select></label>
        {model.guidance && <small>{model.guidance}</small>}
        {model.referenceUpload && <small>添加素材需要单独同意临时公开上传至 Uguu。</small>}
        <div className="av-row av-modes">
          <button aria-pressed={!multi} onClick={() => { setMulti(false); setError('') }}>{model.modes.flf2v ? '文字 / 首尾帧' : '文字 / 单图'}</button>
          {model.modes.ref2v && <button aria-pressed={multi} onClick={() => { setMulti(true); setError('') }}>多参考</button>}
        </div>
        <label>视频提示词<textarea aria-label="视频提示词" placeholder="描述场景、主体动作和镜头变化…" value={prompt} onChange={e => setPrompt(e.target.value)} maxLength={limit}/></label>
        <PromptAssistant choice={scope.choice} prompt={prompt} apply={setPrompt} kind="视频" limit={limit} active={scope.activePage}/>
        {missing && <p role="status">草稿未保存附件，请重新添加。<button onClick={() => { setMulti(false); setMissing(false) }}>改用文生视频</button></p>}
        {multi ? <div className="av-references">
          <label>添加参考素材<input type="file" multiple accept={model.modes.ref2v?.maxVideos ? referenceAccept : imageTypes.join(',')} onChange={event => {
            const files = Array.from(event.target.files ?? [])
            event.target.value = ''
            if (files.length) void append(files)
          }}/></label>
          <small>最多 {model.modes.ref2v?.maxImages} 张图片{model.modes.ref2v?.maxVideos ? '、3 段视频、3 段音频' : ''}，合计 {model.adapter === 'omni' ? '小于 96' : '不超过 128'} MiB。{model.referencePricing && '前 5 张图片免参考费，视频按时长计费。'}</small>
          {refs.map(({ file, type, seconds }, i) => <div className="av-row" key={i}>
            <span>{file.name}{type !== 'image' && ` · ${seconds.toFixed(2)} 秒`}</span>
            {i > 0 && <button aria-label={`前移参考素材 ${i+1}`} onClick={() => {
              const next = [...refs]
              next.splice(i - 1, 0, ...next.splice(i, 1))
              setRefs(next)
            }}>前移</button>}
            <button aria-label={`移除${file.name}`} onClick={() => setRefs(refs.filter((_, index) => index !== i))}>移除</button>
          </div>)}
        </div> : <div className="av-frames">
          <Frame name="首帧" file={first} change={f => { setFirst(f); setMissing(false); if (!f) setLast(undefined) }}/>
          {first && model.modes.flf2v ? <Frame name="尾帧" file={last} change={setLast}/> : <span>{model.modes.flf2v ? '添加首帧切换到图生视频，可再指定尾帧。' : '支持一张图片作为首帧。'}</span>}
        </div>}
        <div className="av-options">
          <label>清晰度<select value={params.resolution} onChange={e => update({ resolution: e.target.value as VideoParams['resolution'] })}>{model.resolutions.filter(v => model.adapter !== 'grok' || v !== '1080p').map(v => <option key={v} value={v}>{formatVideoResolution(v)}</option>)}</select></label>
          {launch?.seconds && launch.seconds!==params.duration && <small>计划时长 {launch.seconds} 秒，本次以所选 {params.duration} 秒计费。</small>}
          <label>时长<select value={params.duration} onChange={e => update({ duration: Number(e.target.value) })}>{Array.from({ length: duration.max - duration.min + 1 }, (_, i) => duration.min + i).map(v => <option key={v} value={v}>{v} 秒</option>)}</select></label>
          <label>画面比例<select value={params.aspectRatio} onChange={e => update({ aspectRatio: e.target.value })}>{model.aspectRatios.map(v => <option key={v} value={v}>{ratio(v)}</option>)}</select></label>
          <label>数量<select value={params.n} onChange={e => update({ n: Number(e.target.value) })}>{(model.fixedQuantity ? [1] : [1, 2, 4]).map(n => <option key={n} value={n}>{n} 条</option>)}</select></label>
        </div>
      </fieldset>
      {account ? <div className="av-check" role="group" aria-label="确认视频费用">
        <strong>工作台账户 {account.mask} · 预计 {credits} 积分</strong>
        <p>{model.displayName} · {formatVideoMode(mode)} · {describe(params)} · {params.n} 条</p>
        {multi && <p>{refs.length} 份参考素材 · 其中参考视频共 {seconds.toFixed(2)} 秒</p>}
        {publicUpload && <label><input type="checkbox" checked={allowPublicUpload} onChange={e => setAllowPublicUpload(e.target.checked)}/>同意将本次所选素材临时公开上传至 Uguu，持有链接的人可访问。请勿使用私密素材。</label>}
        <p>{publicUpload ? '将提示词和临时链接发送至本站。' : '将提示词和当前模式所选素材发送至本站。'}以实际扣费为准，成片自动加入项目素材。</p>
        {!!risks.length && <label><input type="checkbox" checked={approval.ack} onChange={e=>approval.setAck(e.target.checked)}/>同一项目存在相同提示词的未完成视频。请先按原任务查询。已核对，仍要另付费生成。</label>}
        <label>本次预估上限（积分）<input inputMode="decimal" placeholder="可选，最多三位小数" value={approval.limit} onChange={e=>approval.setLimit(e.target.value)}/></label>
        {!approval.allowed && <p role="alert">预估超限、未知或上限格式不正确，已暂停提交。此限制仅校验本机预估。</p>}
        {!approval.connected && <p>已离线，恢复连接后再确认。</p>}
        <div className="av-row"><button onClick={() => setAccount(undefined)}>返回修改</button><button className="av-primary" disabled={!approval.allowed || !approval.connected || (!!risks.length && !approval.ack) || (publicUpload && !allowPublicUpload)} onClick={() => withDesktopWork(submit)}>确认扣费并生成</button></div>
      </div> : <button className="av-primary" disabled={!ready || locked || missing || (multi && !refs.length) || (!prompt.trim() && !(model.allowsImageOnly && first)) || prompt.length > limit} onClick={review}>{busy || generating ? '处理中…' : `生成视频 · 预计 ${credits} 积分`}</button>}
      {error && <p role="alert">{error}</p>}
    </div>
    <div className="av-history">
      <h2>项目视频 <span>{visible.size} / {rows.length}</span></h2>
      <div className="av-row av-filters">
        <input type="search" aria-label="搜索项目视频" placeholder="搜索提示词、模式或任务 ID" value={query} onChange={e => setQuery(e.target.value)}/>
        <button aria-pressed={favorites} onClick={() => setFavorites(!favorites)}>只看收藏</button>
      </div>
      {ready && !rows.length && <div className="av-empty"><strong>从一段镜头描述开始</strong><p>确认费用后可在这里查看进度、播放和下载成片。</p></div>}
      {ready && !!rows.length && !visible.size && <p>没有符合条件的视频。</p>}
      {rows.map(row => {
        const hidden = !visible.has(row)
        // Keep binding completed videos even while the user filters history.
        if (hidden && (!row.outputVideoId || row.workbench?.bound)) return null
        return <div hidden={hidden} key={row.id}><Job row={row} scope={scope} busy={locked} capture={capture} reuse={() => reuse(row)}/></div>
      })}
    </div>
  </section>
}
