import { uncertainImage, useApproval } from './approval'
import { isSeedream55Model, estimateSeedream55Credits } from '../../lib/seedream55'
import { MIDJOURNEY_MODEL, isMidjourneyModel, getMidjourneyVersionOptions } from '../../lib/midjourneyVersions'
import { PromptAssistant } from './PromptAssistant'
import { compressReferenceImage } from '../../lib/referenceImageCompression'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { loadImage, validateMaskMatchesImage } from '../../lib/canvasImage'
import { getBananaModelById, getBananaModelCreditsPerImage, getBananaQualityOptions, isNanoBanana3Model } from '../../lib/bananaModels'
import { getImageThumbnail } from '../../lib/db'
import { ImageQueue, useJobs } from './queue'
import { getImageReferenceLimit } from '../../lib/midjourneyModels'
import { useStore } from '../../store'
import { Icon } from '../Icon'
import { canPersistDraft } from '../workspaceStore'
import { decodePhoto } from '../creation/photo'
import { bindImage, createImages, downloadSelection, gptImage, imageAccount, imageFile, imageModels, originalImage, prepareImage, outputOptions, safeImagePlan, ratios, tiers } from './imageCreation'
import { useCreationDraft } from './drafts'
import { imageHistory, imageKey, type ImagePlan, type ImageRun } from './imageHistory'
import type { CreationProps } from './types'
import './imageCreator.css'

const label = (model: string) => (model === 'gemini-3-pro-image-preview' ? 'Gemini · ' : '') + (getBananaModelById(model)?.displayName || model)
const states = { pending:'待重新确认', done: '已完成', cancelled: '已取消', failed: '生成失败', interrupted: '上次生成已中断', running: '生成中' }
const qualities = { auto: '自动', low: '低', medium: '中', high: '高', xhigh: '超高', max: 'Max' }
function advancedSummary(p: ImagePlan) {
  if(isMidjourneyModel(p.model)) return (getMidjourneyVersionOptions(p.model).find(v=>v.value===(p.version??'mj:8.2'))?.label??'')+' · 每组通常 4 张'
  if (isNanoBanana3Model(p.model)) return [p.thinking && `Thinking ${p.thinking}`, p.googleSearch && 'Google 搜索',
    p.transparent && '透明背景', p.layers && '图层分解'].filter(Boolean).join(' · ')
  if (outputOptions(p.model)) return [(p.format ?? 'png').toUpperCase(),
    p.compression !== undefined && `压缩质量 ${p.compression}%`, `复杂度${qualities[p.complexity ?? 'auto']}`,
    `审核${qualities[p.moderation ?? 'auto']}`].filter(Boolean).join(' · ')
  return ''
}

function MaskEditor({ src, mask, apply, close }: {
  src: string, mask: string, apply: (data: string) => void, close: () => void
}) {
  const modal = useRef<HTMLDialogElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const last = useRef<number[] | null>(null)
  const [size, setSize] = useState(6)
  const [erase, setErase] = useState(false)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    modal.current?.showModal()
    let active = true
    void Promise.all([loadImage(src), mask ? loadImage(mask) : null]).then(([base, prev]) => {
      if (!active) return
      const c = canvas.current!
      c.width = base.naturalWidth
      c.height = base.naturalHeight
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#ff427a'
      if (prev) {
        ctx.fillRect(0, 0, c.width, c.height)
        ctx.globalCompositeOperation = 'destination-out'
        ctx.drawImage(prev, 0, 0)
      }
      setReady(true)
    }).catch(() => setError('无法加载主图或遮罩。'))
    return () => { active = false }
  }, [src, mask])
  function paint(e: PointerEvent<HTMLCanvasElement>) {
    const c = e.currentTarget
    if (!ready || !e.isPrimary) return
    if (e.type === 'pointerdown') c.setPointerCapture(e.pointerId)
    else if (!c.hasPointerCapture(e.pointerId)) return
    const bounds = c.getBoundingClientRect()
    const x = (e.clientX - bounds.left) * c.width / bounds.width
    const y = (e.clientY - bounds.top) * c.height / bounds.height
    const ctx = c.getContext('2d')!
    ctx.globalCompositeOperation = erase ? 'destination-out' : 'source-over'
    ctx.strokeStyle = '#ff427a'
    ctx.lineWidth = Math.max(1, Math.min(c.width, c.height) * size / 100)
    ctx.lineCap = 'round'
    ctx.beginPath()
    const [px, py] = last.current ?? [x, y]
    ctx.moveTo(px, py)
    ctx.lineTo(x, y)
    ctx.stroke()
    last.current = [x, y]
  }
  async function save() {
    const overlay = canvas.current!
    const out = document.createElement('canvas')
    out.width = overlay.width
    out.height = overlay.height
    const ctx = out.getContext('2d')!
    ctx.fillRect(0, 0, out.width, out.height)
    ctx.globalCompositeOperation = 'destination-out'
    ctx.drawImage(overlay, 0, 0)
    const data = out.toDataURL()
    out.width = 0
    try {
      await validateMaskMatchesImage(data, src)
      if (canvas.current) apply(data)
    } catch { setError('请在主图上涂抹需要修改的区域。') }
  }
  return <dialog className="ic-mask" aria-label="编辑遮罩" ref={modal} onCancel={close}>
    <header><strong>局部编辑 · 参考图 1</strong><button onClick={close}>取消</button></header>
    <div className="ic-paint"><img src={src} alt="编辑主图" /><canvas ref={canvas} onPointerDown={paint}
      onPointerMove={paint} onLostPointerCapture={() => { last.current = null }} /></div>
    <p>红色区域将交给模型修改。请在提示词中描述改动。</p>
    <div className="ic-actions">
      <label>笔刷 <input type="range" min={1} max={40} value={size} onChange={e => setSize(Number(e.target.value))} /> {size}%</label>
      <button aria-pressed={erase} onClick={() => setErase(!erase)}>{erase ? '切换到画笔' : '切换到橡皮擦'}</button>
      <button onClick={() => { const c = canvas.current!; c.getContext('2d')!.clearRect(0, 0, c.width, c.height) }}>清空重画</button>
      <button disabled={!ready} onClick={save}>应用遮罩</button>
    </div>
    {error && <p role="alert">{error}</p>}
  </dialog>
}
async function readFile(file: File) {
  const bitmap = await decodePhoto(file)
  bitmap.close()
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(Error('无法读取参考图。'))
    reader.readAsDataURL(file)
  })
}

function Thumbnail({ id }: { id: string }) {
  const [src, setSrc] = useState<string>()
  useEffect(() => {
    let active = true
    void getImageThumbnail(id).then(row => { if (active) setSrc(row?.thumbnailDataUrl) }).catch(() => {})
    return () => { active = false }
  }, [id])
  return src ? <img src={src} alt="生成图片" /> : <span>查看原图</span>
}

type ImageProps = CreationProps & { queue?:ImageQueue; activePage?:boolean }

export function ImageCreator(props: ImageProps) {
  return <ImageEditor key={JSON.stringify([props.owner, props.project, props.task, props.session, props.launch?.nonce])} {...props} />
}

function ImageEditor(props: ImageProps) {
  const key = imageKey(props)
  const [plan, setPlan] = useState<ImagePlan>({ model: imageModels[0], ratio: '1:1', tier: '1K', prompt: props.launch?.prompt || '', count: [1,2,3,4].includes(props.launch?.count??0) ? props.launch!.count! : 1 })
  const { model, ratio, tier, prompt, count } = plan
  const [refs, setRefs] = useState<string[]>([])
  const [mask, setMask] = useState('')
  const [missing, setMissing] = useState<{ files: number; masked: boolean }>()
  const attachments = missing ?? (refs.length ? { files: refs.length, masked: !!mask } : undefined)
  useCreationDraft(props, 'image', { ...plan, attachments }, saved => {
    setPlan(safeImagePlan(saved))
    if (saved.attachments?.files) setMissing(saved.attachments)
  })
  const incomplete = missing && (refs.length < missing.files || (missing.masked && !mask))
  useEffect(() => { if (missing && !incomplete) setMissing(undefined) }, [missing, incomplete])
  const [editing, setEditing] = useState(false)
  const [search, setSearch] = useState('')
  const [archived, setArchived] = useState(false)
  const [starred, setStarred] = useState(false)
  const [favorites, setFavorites] = useState<string[]>([])
  const favoriteKey = key.replace('image.history.', 'image.favorites.')
  const [selected, setSelected] = useState<string[]>([])
  const [format, setFormat] = useState('original')
  const [quality, setQuality] = useState(90)
  const [rows, setRows] = useState<ImageRun[]>([])
  const [shown, setShown] = useState(12)
  const [account, setAccount] = useState<Awaited<ReturnType<typeof imageAccount>>>()
  const [fallback] = useState(()=>new ImageQueue())
  const queue = props.queue ?? fallback
  const jobs = useJobs(queue)
  const localJobs = jobs.rows.filter(j=>j.project===props.project)
  const busy = !!localJobs.length
  useEffect(()=>{
    try { setRows(imageHistory(key,jobs.rows.map(j=>j.run)).filter(row=>row.status!=='pending'||!jobs.rows.some(j=>j.run===row.id))) }
    catch { setError('读取图片历史失败，请检查本机存储。') }
  },[jobs,key])
  const reviewVersion = useRef(0)
  useEffect(() => {
    if (props.activePage === false) { reviewVersion.current++; setAccount(undefined) }
  }, [props.activePage])
  const [loading, setLoading] = useState(Boolean(props.launch?.image))
  const [error, setError] = useState('')
  const [partial, setPartial] = useState('')
  const [zoom, setZoom] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const lifetime = useRef<AbortController | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const limit = getImageReferenceLimit(model)
  const mj=isMidjourneyModel(model)
  const needsUpload=model===MIDJOURNEY_MODEL && refs.length>0
  const [allowUpload,setUpload]=useState(false)
  const credits = isSeedream55Model(model) ? estimateSeedream55Credits(refs.length, 1, tier) : mj?getBananaModelById(model)?.pricePerTaskCredits:getBananaModelCreditsPerImage(model, tier)
  const risks=rows.filter(row=>row.prompt===prompt && row.model===model && (uncertainImage(row)||row.remote))
  const duplicate=risks.length>0||localJobs.some(row=>row.prompt===prompt && row.model===model)
  const approval=useApproval([plan,credits,refs,mask,risks.map(r=>r.id).join(','),duplicate],credits==null ? undefined : credits*count)
  const locked = loading || !!account || editing
  const filtered = rows.filter(row => !!row.archived === archived && (!starred || row.outputs.some(id => favorites.includes(id))) &&
    `${row.prompt} ${row.model} ${label(row.model)} ${states[row.status]}`.toLowerCase().includes(search.trim().toLowerCase()))
  useEffect(() => {
    const alive = new AbortController()
    lifetime.current = alive
    try {
      const saved = JSON.parse(localStorage.getItem(favoriteKey) || '[]')
      if (Array.isArray(saved)) setFavorites(saved.filter(id => typeof id === 'string'))
    } catch { setError('读取收藏失败，请检查本机存储。') }
    if (props.launch?.image) void readFile(props.launch.image).then(url => {
      if (!alive.signal.aborted) setRefs([url])
    }).catch(() => { if (!alive.signal.aborted) setError('无法读取传入图片，请重新上传。') })
      .finally(() => { if (!alive.signal.aborted) setLoading(false) })
    return () => { alive.abort(); if (!props.queue) queue.clear() }
  }, [key, props.launch?.nonce])

  useEffect(() => {
    if (!props.locate) return
    const index = rows.findIndex(row => row.id === props.locate?.id)
    if (index < 0) return
    setSearch('')
    setArchived(!!rows[index].archived)
    setStarred(false)
    setShown(n => Math.max(n, index + 1))
    const frame = requestAnimationFrame(() => document.getElementById(`image-${props.locate?.id}`)?.focus())
    return () => cancelAnimationFrame(frame)
  }, [props.locate, rows.length > 0])
  const patch = (update: Partial<ImagePlan>) => setPlan(prev => ({ ...prev, ...update }))
  function updateRefs(next: string[]) {
    if (refs[0] !== next[0] && mask) {
      setMask('')
      setError('主图已更换，请重新绘制遮罩。')
    }
    setCompression('')
    setRefs(next)
  }
  function move(from: number, to: number) {
    if (locked || !refs[from] || !refs[to] || from === to) return
    const next = [...refs]
    next.splice(to, 0, ...next.splice(from, 1))
    updateRefs(next)
  }
  function favorite(id: string) {
    const next = favorites.includes(id) ? favorites.filter(item => item !== id) : [...favorites, id]
    try {
      localStorage.setItem(favoriteKey, JSON.stringify(next))
      setFavorites(next)
    } catch { setError('保存收藏失败，请检查本机存储。') }
  }
  function archive(row: ImageRun) {
    try {
      const next = imageHistory(key, queue.read().rows.map(job => job.run)).map(item =>
        item.id === row.id && item.status === 'done' ? { ...item, archived: !item.archived } : item)
      localStorage.setItem(key, JSON.stringify(next))
      setRows(next.filter(item => !queue.read().rows.some(job => job.run === item.id && item.status === 'pending')))
      setSelected(ids => ids.filter(id => !row.outputs.includes(id)))
    } catch { setError('无法更新归档，请检查本机存储。') }
  }
  function save(row: ImageRun) {
    const next = [row, ...imageHistory(key,queue.read().rows.map(j=>j.run)).filter(old => old.id !== row.id)]
    setRows(next)
    localStorage.setItem(key, JSON.stringify(next))
  }
  async function action(work: () => Promise<void>, failure: string, confirmed = false) {
    if (loading || editing || (account && !confirmed)) return
    setLoading(true)
    setError('')
    try { await work() } catch { setError(failure) } finally { setLoading(false) }
  }
  function upload(files: File[]) {
    if (!files.length) return
    if (refs.length + files.length > limit) return setError(`此模型最多支持 ${limit} 张参考图。`)
    if (refs.reduce((sum, url) => sum + url.length, 0) + files.reduce((sum, f) => sum + f.size * 4 / 3, 0) > 128 * 1024 ** 2)
      return setError('参考图总大小需小于 96 MB。')
    void action(async () => {
      const added = []
      for (const file of files) added.push(await readFile(file))
      updateRefs([...refs, ...added])
    }, '请使用可读取的 PNG、JPEG 或 WebP，每张不超过 20 MB、3200 万像素。')
  }
  const [compression, setCompression] = useState('')
  async function compress() {
    const next: string[] = []
    let saved = 0
    for (const url of refs) {
      const original = imageFile(url)
      const smaller = await compressReferenceImage(original, refs.length)
      next.push(smaller ? await readFile(smaller) : url)
      if (smaller) saved += original.size - smaller.size
    }
    updateRefs(next)
    setCompression(saved ? `本次节省 ${(saved / 1024 ** 2).toFixed(2)} MB，原文件未改动。` : '当前参考图无需压缩。')
  }
  function lookup(row: ImageRun) {
    void action(async()=>{
      const account=await imageAccount(props)
      lifetime.current!.signal.throwIfAborted()
      if (!queue.add({project:props.project, task:props.task, stepId:row.stepId, run:row.id, prompt:row.prompt, model:row.model, count:row.count, bytes:0,
        execute:(signal,progress)=>createImages(props,row,[],account.accountId,signal,next=>{save(next);progress(next.id,next.completed)},setPartial,undefined,row,false,true),
        error:()=>setError('查询未成功，请查看本站任务状态。未重新生成。')})) throw Error()
    },'无法查询，请核对账户或稍后再试。')
  }
  function confirm() {
    approval.review()
    setUpload(false)
    if(mj && prompt.length>32768) return setError('请将提示词缩短至 32768 字以内。')
    if (!canPersistDraft(useStore.getState().settings, prompt)) return setError('提示词含疑似密钥，请移除后再生成。')
    const version = ++reviewVersion.current
    void action(async () => {
      const result = await imageAccount(props)
      if (version === reviewVersion.current && !lifetime.current?.signal.aborted) setAccount(result)
    }, '工作台账户或项目已变更，请重新连接。')
  }
  function start() {
    if (!account || (needsUpload && !allowUpload) || props.activePage === false || incomplete) return
    if ((duplicate && !approval.ack) || !approval.take()) {
      setAccount(undefined);setError('连接、任务或报价已变化，请重新核对。');return
    }
    setAccount(undefined)
    setSearch('')
    setArchived(false)
    setStarred(false)
    if (results.current) results.current.scrollTop = 0
    const alive=lifetime.current!
    void action(async()=>{
    const pending=await prepareImage(props,safeImagePlan(plan),refs,alive.signal,mask||undefined)
    alive.signal.throwIfAborted()
    pending.estimatedCredits = credits == null ? undefined : Number((credits * count).toFixed(3))
    save(pending)
    const discard=()=>{
      try {
        const next=imageHistory(key,queue.read().rows.map(j=>j.run)).filter(item=>item.id!==pending.id)
        localStorage.setItem(key,JSON.stringify(next))
        setRows(next)
      } catch { setError('待确认记录清理失败。') }
    }
    const accepted = queue.add({prompt,model,count,project:props.project,task:props.task,stepId:props.launch?.stepId,run:pending.id,discard,bytes:refs.reduce((n,url)=>n+url.length,mask.length),
      execute:async (signal, progress)=>{
        try {
          await createImages(props, plan, refs, account.accountId, signal, row => { save(row); progress(row.id, row.completed) }, setPartial, mask || undefined,pending,needsUpload && allowUpload)
        } finally {setPartial('')}
      },
      error:(e,cancelled)=>{
        const message = e instanceof Error ? e.message : ''
        setError(cancelled ? '已取消，已提交的请求仍可能计费。' : /^(本站|工作台|图片请求|请核对|没有收到)/.test(message)
          ? message : '生成或保存失败，请核对本站记录和本机存储后再试。')
      },
    })
    if (!accepted) { discard(); setError('队列已满，请等待任务完成或减少参考图。') }
    },'未能保存排队参数，未提交。请检查本机存储。', true)
  }
  function reuse(row: ImageRun) {
    void action(async () => {
      const images = await Promise.all(row.refs.map(originalImage))
      const restored = safeImagePlan(row)
      const prevMask = row.maskId ? await originalImage(row.maskId) : ''
      setMissing(undefined)
      setMask(prevMask)
      setRefs(images)
      setPlan({ ...restored,
        count: row.status === 'done' ? row.count : Math.max(1, row.count - row.completed) })
      panel.current?.scrollTo(0, 0)
      if (row.status !== 'done') setError('已恢复剩余数量，请先核对本站记录，避免重复扣费。')
    }, '历史参考图已移除，请重新上传。')
  }
  function useOutput(id: string, use: (url: string) => void) {
    void action(async () => {
      const url = await originalImage(id)
      if (!lifetime.current?.signal.aborted) use(url)
    }, '无法读取原图，请检查本机素材库。')
  }
  return <div className="ats-image-creator" onPaste={e => {
    if (e.clipboardData.files.length) {
      e.preventDefault()
      upload(Array.from(e.clipboardData.files))
    }
  }} onDragOver={e => e.preventDefault()} onDrop={e => {
    e.preventDefault()
    upload(Array.from(e.dataTransfer.files))
  }}>
    <div className="ic-panel" ref={panel}>
      <header><strong>{refs.length ? '图生图' : '文生图'}</strong><button onClick={props.onLibrary}><Icon name="gallery" />素材库</button></header>
      <fieldset disabled={locked}>
        <label>图片模型<select value={model} onChange={e => {
          const model = e.target.value
          if (!gptImage(model) && mask) { setMask(''); setError('该模型不支持局部编辑，已移除遮罩。') }
          const quality = plan.quality ?? 'auto'
          setPlan({ model, prompt, count, ratio:!ratios(model).includes(ratio)?'1:1':ratio, tier: tiers(model).includes(tier) ? tier : tiers(model)[0],
            quality: gptImage(model) && getBananaQualityOptions(model).includes(quality) ? quality : 'auto',
            ...(isNanoBanana3Model(model) ? { thinking: plan.thinking, googleSearch: plan.googleSearch,
              transparent: plan.transparent, layers: plan.layers } : {}) })
        }}>{imageModels.map(item => <option value={item} key={item}>{label(item)}</option>)}</select></label>
        <label>图片提示词<textarea aria-label="图片提示词" rows={5} value={prompt} maxLength={65536} placeholder="描述主体、环境、光线和画面风格…" onChange={e => patch({ prompt: e.target.value })} /></label>
        <PromptAssistant choice={props.choice} prompt={prompt} apply={prompt => patch({ prompt })} kind="图片" limit={65536} active={props.activePage}/>
        <div className="ic-bar">参考图 <small>拖入、粘贴或拖动排序 · {refs.length} / {limit}</small></div>
        <div className="ic-refs">
          {refs.map((src, i) => <div key={i} draggable={!locked} className="ic-ref"
            onDragStart={e => e.dataTransfer.setData('application/x-image-index', String(i))}
            onDrop={e => {
              const index = e.dataTransfer.getData('application/x-image-index')
              if (index) move(Number(index), i)
            }}>
            <img draggable={false} src={src} alt={`参考图 ${i+1}`} />
            <button aria-label={`移除参考图 ${i+1}`} onClick={() => updateRefs(refs.filter((_, n) => n !== i))}><Icon name="close" /></button>
            {i > 0 && <button aria-label={`前移参考图 ${i+1}`} onClick={() => move(i, i - 1)}>←</button>}
          </div>)}
          <button className="ic-add" disabled={refs.length >= limit} onClick={() => input.current?.click()}><Icon name="plus" />上传参考图</button>
          <input hidden ref={input} type="file" multiple accept="image/png,image/jpeg,image/webp" onChange={e => {
            upload(Array.from(e.target.files || [])); e.target.value = ''
          }} />
        </div>
        {!!refs.length && <div className="ic-actions"><button disabled={!!mask} onClick={() => action(compress, '压缩失败，已保留原图。')}>压缩参考图</button>
          <small role="status">{mask ? '清除遮罩后可压缩' : compression || '仅处理草稿，可能降低清晰度'}</small></div>}
        {gptImage(model) && <div className="ic-actions">
          <label>生成画质 <select value={plan.quality ?? 'auto'} onChange={e => patch({ quality: e.target.value as ImagePlan['quality'] })}>
            {getBananaQualityOptions(model).map(v => <option key={v} value={v}>{qualities[v]}</option>)}</select></label>
          {!!refs.length && <button onClick={() => setEditing(true)}>{mask ? '修改遮罩' : '局部编辑首图'}</button>}
          {mask && <button onClick={() => setMask('')}>移除遮罩</button>}
        </div>}
        <div className="ic-sizes">
          <label>画面比例<select value={ratio} onChange={e => patch({ ratio: e.target.value as ImagePlan['ratio'] })}>{ratios(model).map(r => <option key={r} value={r}>{r === 'auto' ? '自动' : r}</option>)}</select></label>
          {mj?<label>版本<select value={plan.version??'mj:8.2'} onChange={e=>patch({version:e.target.value})}>{getMidjourneyVersionOptions(model).map(v=><option key={v.value} value={v.value}>{v.label}</option>)}</select></label>:<label>分辨率<select value={tier} onChange={e => patch({ tier: e.target.value as ImagePlan['tier'],
            layers: e.target.value === '8K' ? undefined : plan.layers })}>{tiers(model).map(t => <option key={t}>{t}</option>)}</select></label>
          }<label>数量<select value={count} onChange={e => patch({ count: Number(e.target.value) })}>{[1,2,3,4].map(n => <option key={n} value={n}>{n} {mj?'组':'张'}</option>)}</select></label>
        </div>
        {isNanoBanana3Model(model) && <div className="ic-advanced">
          <label>Thinking 思考强度<select value={plan.thinking ?? ''} onChange={e => patch({ thinking: (e.target.value || undefined) as ImagePlan['thinking'] })}>
            <option value="">自动</option><option value="LOW">低</option><option value="MEDIUM">中</option><option value="HIGH">高</option>
          </select></label>
          <label><input type="checkbox" checked={!!plan.googleSearch} onChange={e => patch({ googleSearch: e.target.checked })} /> Google 搜索</label>
          <label><input type="checkbox" checked={!!plan.transparent} onChange={e => patch({ transparent: e.target.checked })} /> 透明背景</label>
          <label><input type="checkbox" disabled={tier === '8K'} checked={!!plan.layers} onChange={e => patch({ layers: e.target.checked })} /> 图层分解</label>
          {tier === '8K' && <small>8K 不支持图层分解</small>}
        </div>}
        {outputOptions(model) && <div className="ic-advanced">
          <label>输出格式<select value={plan.format ?? 'png'} onChange={e => patch({ format: e.target.value as ImagePlan['format'],
            compression: e.target.value === 'png' ? undefined : plan.compression ?? 90 })}>
            <option value="png">PNG</option><option value="jpeg">JPEG</option><option value="webp">WebP</option>
          </select></label>
          <label>复杂度<select value={plan.complexity ?? 'auto'} onChange={e => patch({ complexity: e.target.value as ImagePlan['complexity'] })}>
            {(['auto','low','medium','high'] as const).map(v => <option key={v} value={v}>{qualities[v]}</option>)}
          </select></label>
          <label>内容审核<select value={plan.moderation ?? 'auto'} onChange={e => patch({ moderation: e.target.value as ImagePlan['moderation'] })}>
            <option value="auto">自动</option><option value="low">低</option>
          </select></label>
          {plan.format && plan.format !== 'png' && <label>压缩质量 {plan.compression ?? 90}%
            <input type="range" min={0} max={100} value={plan.compression ?? 90} onChange={e => patch({ compression: Number(e.target.value) })} /></label>}
          <small>GIF 和 SVG 请在经典版生成。</small>
        </div>}
      </fieldset>
      {refs.length > limit && <p role="alert">请移除多余参考图，此模型最多支持 {limit} 张。</p>}
      {error && <p role="alert">{error}</p>}
      {incomplete && <div role="alert">草稿未保存 {missing.files} 张参考图{missing.masked && '和遮罩'}，请补齐或复用历史参数。
        <button disabled={locked} onClick={() => setMissing(undefined)}>{refs.length ? '改用当前参考图' : '明确改为文生图'}</button></div>}
      {account ? <div className="ic-confirm"><p>本站账户 {account.mask} · {count} 次请求 · {refs.length} 张参考图{mask && ' · 上传首图遮罩'}</p>
        {needsUpload && <label><input type="checkbox" checked={allowUpload} onChange={e=>setUpload(e.target.checked)}/>同意将本次参考图临时公开上传至 Uguu。持有链接者可访问，请勿使用私密素材。</label>}
        {advancedSummary(plan) && <p>{advancedSummary(plan)}</p>}
        <small>{credits == null ? '价格待确认' : `本机估算 ${Number((credits * count).toFixed(3))} 积分`}，以本站实际扣费为准。确认后将上传提示词和参考图。</small>
        {duplicate && <label><input type="checkbox" checked={approval.ack} onChange={e=>approval.setAck(e.target.checked)}/>相同请求仍在执行或结果待核对。已核对本站记录，仍要另付费生成。</label>}
        <label>本次预估上限（积分）<input inputMode="decimal" placeholder="可选，最多三位小数" value={approval.limit} onChange={e=>approval.setLimit(e.target.value)}/></label>
        {!approval.allowed && <p role="alert">预估超限、未知或上限格式不正确，已暂停提交。此限制仅校验本机预估。</p>}
        {!approval.connected && <p>已离线，恢复连接后再确认。</p>}
        <div className="ic-bar"><button onClick={() => setAccount(undefined)}>返回修改</button><button className="ic-primary" disabled={!approval.allowed || !approval.connected || (duplicate && !approval.ack) || (needsUpload && !allowUpload)} onClick={start}>确认生成</button></div></div>
        : <button className="ic-primary" disabled={locked || !!incomplete || !prompt.trim() || refs.length > limit} onClick={confirm}>{busy?'加入图片队列':'生成图片'}</button>}
      {busy && <><progress aria-label="图片生成中" /><small>{jobs.paused?'队列已暂停，请到任务中心继续。':`队列中 ${jobs.rows.length} 项，可修改参数并确认下一项。`}切换项目后仍会执行，退出后待提交项需重新确认。已提交的请求可能计费。</small>
        <button onClick={() => queue.cancel(localJobs[0].id)}>取消生成</button></>}
    </div>
    <div className="ic-results" ref={results}>
      <header><strong>项目图片</strong><small>{rows.length} 次创作</small></header>
      {!!rows.length && <div className="ic-filters">
        <input type="search" aria-label="搜索图片" placeholder="搜索提示词、模型或状态" value={search} onChange={e => setSearch(e.target.value)} />
        <button aria-pressed={starred} onClick={() => setStarred(!starred)}>只看收藏</button>
        <button aria-pressed={archived} onClick={() => { setArchived(!archived); setSelected([]); setShown(12) }}>
          {archived ? '返回当前记录' : `已归档 (${rows.filter(row => row.archived).length})`}
        </button>
        {archived && <small>归档仅隐藏创作记录，原图与项目引用仍保留。</small>}
        {!!selected.length && <>
          <select aria-label="批量下载格式" value={format} onChange={e => setFormat(e.target.value)}>
            <option value="original">原始格式</option><option value="jpeg">JPEG 白底</option><option value="webp">WebP</option>
          </select>
          {format !== 'original' && <label>导出质量 {quality}% <input type="range" min="1" max="100" value={quality} onChange={e => setQuality(Number(e.target.value))} /></label>}
          <button disabled={locked} onClick={() => action(() => downloadSelection(selected, format, quality, lifetime.current!.signal),
            '无法打包，请检查原图并将每批控制在 128 MB 内。')}>批量下载 ({selected.length})</button>
          <button onClick={() => setSelected([])}>取消选择</button>
        </>}
      </div>}
      {!!rows.length && !filtered.length && <p>没有符合条件的图片</p>}
      {partial && <img className="ic-partial" alt="生成预览" src={partial} />}
      {!rows.length && <div className="ic-empty"><Icon name="image" /><strong>在这里预览生成结果</strong><span>输入提示词，或添加参考图继续创作</span></div>}
      {filtered.slice(0, shown).map(row => <article tabIndex={-1} id={`image-${row.id}`} key={row.id}>
        <div className="ic-bar"><strong>{states[row.status]} · {row.completed}/{row.count}</strong>
          {row.status === 'done' && <button disabled={locked} onClick={() => archive(row)}>{row.archived ? '恢复记录' : '归档记录'}</button>}
          {row.remote && <button disabled={locked || busy} onClick={()=>lookup(row)}>继续查询原任务</button>}
          <button disabled={locked || row.status === 'running' || !!row.remote} onClick={() => reuse(row)}>{row.status === 'done' ? '复用参数' : row.status==='pending'?'恢复参数':'重试'}</button></div>
        {row.estimatedCredits!=null && <small>整批预估 {row.estimatedCredits} 积分 · 实扣以本站账单为准</small>}
        {uncertainImage(row) && row.status!=='running' && <p role="alert">提交结果待核对，可能已经计费。不会自动重发，请先核对本站记录。</p>}
        <p>{row.prompt}</p><small>{label(row.model)} · {row.ratio} · {isMidjourneyModel(row.model)?'按组':row.tier} · {row.refs.length} 张参考图</small>
        {gptImage(row.model) && <small> · 画质{qualities[row.quality ?? 'auto']}{row.maskId && ' · 局部编辑'}</small>}
        {advancedSummary(row) && <small> · {advancedSummary(row)}</small>}
        <div className="ic-grid">{row.outputs.filter(id => !starred || favorites.includes(id)).map((id, i) => <div key={id+i}>
          <button className="ic-thumb" aria-label="放大图片" disabled={locked} onClick={() => useOutput(id, url => { setZoom(url); dialog.current?.showModal() })}><Thumbnail id={id} /></button>
          <div className="ic-actions">
            <label><input type="checkbox" checked={selected.includes(id)} onChange={e => setSelected(e.target.checked ?
              [...selected, id] : selected.filter(value => value !== id))} /> 选择</label>
            <button aria-pressed={favorites.includes(id)} onClick={() => favorite(id)}>{favorites.includes(id) ? '取消收藏' : '收藏'}</button>
            <button disabled={locked} onClick={() => useOutput(id, url => { const a = document.createElement('a'); a.href = url; a.download = imageFile(url).name; a.click() })}>下载原图</button>
            <button disabled={locked} onClick={() => useOutput(id, url => updateRefs([url]))}>作为参考图</button>
            <button disabled={locked} onClick={() => useOutput(id, url => props.onEdit(imageFile(url)))}>编辑图片</button>
            <button disabled={locked} onClick={() => useOutput(id, url => props.onVideo(imageFile(url), row.prompt))}>图生视频</button>
          </div>
          {row.unbound.includes(id) && <button disabled={locked || busy} onClick={() => action(async () => {
            await bindImage(props, id)
            save({ ...row, unbound: row.unbound.filter(value => value !== id) })
          }, '绑定失败，请检查项目和本机素材。')}>未加入项目 · 重新绑定</button>}
        </div>)}</div>
        {row.status === 'done' && !row.unbound.length && <small>已保存到本机库并加入项目素材</small>}
      </article>)}
      {filtered.length > shown && <button onClick={() => setShown(shown + 12)}>加载更多创作</button>}
    </div>
    <dialog ref={dialog} onClose={() => setZoom('')} aria-label="查看原图">
      <button onClick={() => dialog.current?.close()}>关闭预览</button>{zoom && <img alt="生成原图" src={zoom} />}
    </dialog>
    {editing && <MaskEditor src={refs[0]} mask={mask} close={() => setEditing(false)} apply={data => { setMask(data); setEditing(false) }} />}
  </div>
}
