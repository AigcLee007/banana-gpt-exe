import { useEffect, useRef, useState } from 'react'
import { getBananaModelById, getBananaModelCreditsPerImage } from '../../lib/bananaModels'
import { getImageThumbnail } from '../../lib/db'
import { withDesktopWork } from '../../lib/desktopWorkActivity'
import { GEMINI_ASPECT_RATIOS, type GeminiAspectRatio, type GeminiImageSize } from '../../lib/geminiImageSizing'
import { getImageReferenceLimit } from '../../lib/midjourneyModels'
import { useStore } from '../../store'
import { Icon } from '../Icon'
import { canPersistDraft } from '../workspaceStore'
import { decodePhoto } from '../creation/photo'
import { bindImage, createImages, imageAccount, imageFile, imageModels, originalImage, tiers } from './imageCreation'
import { imageHistory, imageKey, type ImagePlan, type ImageRun } from './imageHistory'
import type { CreationProps } from './types'
import './imageCreator.css'

const label = (model: string) => (model === 'gemini-3-pro-image-preview' ? 'Gemini · ' : '') + (getBananaModelById(model)?.displayName || model)
const states = { done: '已完成', cancelled: '已取消', failed: '生成失败', interrupted: '上次生成已中断', running: '生成中' }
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

type ImageProps = CreationProps & { running: (value: boolean) => void }

export function ImageCreator(props: ImageProps) {
  return <ImageEditor key={JSON.stringify([props.owner, props.project, props.task, props.session, props.launch?.nonce])} {...props} />
}

function ImageEditor(props: ImageProps) {
  const key = imageKey(props)
  const [plan, setPlan] = useState<ImagePlan>({ model: imageModels[0], ratio: '1:1', tier: '1K', prompt: props.launch?.prompt || '', count: 1 })
  const { model, ratio, tier, prompt, count } = plan
  const [refs, setRefs] = useState<string[]>([])
  const [rows, setRows] = useState<ImageRun[]>([])
  const [shown, setShown] = useState(12)
  const [account, setAccount] = useState<Awaited<ReturnType<typeof imageAccount>>>()
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(Boolean(props.launch?.image))
  const [error, setError] = useState('')
  const [partial, setPartial] = useState('')
  const [zoom, setZoom] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const controller = useRef<AbortController | null>(null)
  const lifetime = useRef<AbortController | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const limit = getImageReferenceLimit(model)
  const credits = getBananaModelCreditsPerImage(model, tier)
  const locked = busy || loading || !!account
  useEffect(() => {
    const alive = new AbortController()
    lifetime.current = alive
    try { setRows(imageHistory(key)) } catch { setError('读取图片历史失败，请检查本机存储。') }
    if (props.launch?.image) void readFile(props.launch.image).then(url => {
      if (!alive.signal.aborted) setRefs([url])
    }).catch(() => { if (!alive.signal.aborted) setError('无法读取传入图片，请重新上传。') })
      .finally(() => { if (!alive.signal.aborted) setLoading(false) })
    return () => { alive.abort(); controller.current?.abort() }
  }, [key, props.launch?.nonce])

  const patch = (update: Partial<ImagePlan>) => setPlan(prev => ({ ...prev, ...update }))
  function save(row: ImageRun) {
    const next = [row, ...imageHistory(key).filter(old => old.id !== row.id)]
    setRows(next)
    localStorage.setItem(key, JSON.stringify(next))
  }
  async function action(work: () => Promise<void>, failure: string) {
    if (locked) return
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
      setRefs([...refs, ...added])
    }, '请使用可读取的 PNG、JPEG 或 WebP，每张不超过 20 MB、3200 万像素。')
  }
  function confirm() {
    if (!canPersistDraft(useStore.getState().settings, prompt)) return setError('提示词含疑似密钥，请移除后再生成。')
    void action(async () => setAccount(await imageAccount(props)), '工作台账户或项目已变更，请重新连接。')
  }
  async function start() {
    if (!account || controller.current) return
    const run = new AbortController()
    props.running(true)
    controller.current = run
    setBusy(true)
    setAccount(undefined)
    if (results.current) results.current.scrollTop = 0
    try {
      await withDesktopWork(() => createImages(props, plan, refs, account.accountId, run.signal, save, setPartial))
    } catch (e) {
      const message = e instanceof Error ? e.message : ''
      setError(run.signal.aborted ? '已取消，已提交的请求仍可能计费。' : /^(本站|工作台|图片请求|请核对|没有收到)/.test(message)
        ? message : '生成或保存失败，请核对本站记录和本机存储后再试。')
    } finally {
      setPartial('')
      props.running(false)
      controller.current = null
      setBusy(false)
    }
  }
  function reuse(row: ImageRun) {
    void action(async () => {
      const images = await Promise.all(row.refs.map(originalImage))
      setRefs(images)
      setPlan({ prompt: row.prompt, model: row.model, tier: row.tier, ratio: row.ratio,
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
  return <div className="ats-image-creator">
    <div className="ic-panel" ref={panel}>
      <header><strong>{refs.length ? '图生图' : '文生图'}</strong><button onClick={props.onLibrary}><Icon name="gallery" />素材库</button></header>
      <fieldset disabled={locked}>
        <label>图片模型<select value={model} onChange={e => {
          const model = e.target.value
          patch({ model, tier: tiers(model).includes(tier) ? tier : tiers(model)[0] })
        }}>{imageModels.map(item => <option value={item} key={item}>{label(item)}</option>)}</select></label>
        <label>图片提示词<textarea aria-label="图片提示词" rows={5} value={prompt} maxLength={65536} placeholder="描述主体、环境、光线和画面风格…" onChange={e => patch({ prompt: e.target.value })} /></label>
        <div className="ic-bar">参考图 <small>{refs.length} / {limit}</small></div>
        <div className="ic-refs">
          {refs.map((src, i) => <button key={i} aria-label={`移除参考图 ${i+1}`} onClick={() => setRefs(refs.filter((_, n) => n !== i))}>
            <img src={src} alt={`参考图 ${i+1}`} /><Icon name="close" /></button>)}
          <button className="ic-add" disabled={refs.length >= limit} onClick={() => input.current?.click()}><Icon name="plus" />上传参考图</button>
          <input hidden ref={input} type="file" multiple accept="image/png,image/jpeg,image/webp" onChange={e => {
            upload(Array.from(e.target.files || [])); e.target.value = ''
          }} />
        </div>
        <div className="ic-sizes">
          <label>画面比例<select value={ratio} onChange={e => patch({ ratio: e.target.value as GeminiAspectRatio })}>{GEMINI_ASPECT_RATIOS.map(r => <option key={r}>{r}</option>)}</select></label>
          <label>分辨率<select value={tier} onChange={e => patch({ tier: e.target.value as GeminiImageSize })}>{tiers(model).map(t => <option key={t}>{t}</option>)}</select></label>
          <label>数量<select value={count} onChange={e => patch({ count: Number(e.target.value) })}>{[1,2,3,4].map(n => <option key={n} value={n}>{n} 张</option>)}</select></label>
        </div>
      </fieldset>
      {refs.length > limit && <p role="alert">请移除多余参考图，此模型最多支持 {limit} 张。</p>}
      {error && <p role="alert">{error}</p>}
      {account ? <div className="ic-confirm"><p>本站账户 {account.mask} · {count} 次请求 · {refs.length} 张参考图</p>
        <small>{credits == null ? '价格待确认' : `本机估算 ${Number((credits * count).toFixed(3))} 积分`}，以本站实际扣费为准。确认后将上传提示词和参考图。</small>
        <div className="ic-bar"><button onClick={() => setAccount(undefined)}>返回修改</button><button className="ic-primary" onClick={start}>确认生成</button></div></div>
        : busy ? <><progress aria-label="图片生成中" /><small>切换任务或账号会取消生成，已提交的请求可能计费。</small>
          <button className="ic-primary" onClick={() => controller.current?.abort()}>取消生成</button></>
        : <button className="ic-primary" disabled={locked || !prompt.trim() || refs.length > limit} onClick={confirm}>生成图片</button>}
    </div>
    <div className="ic-results" ref={results}>
      <header><strong>项目图片</strong><small>{rows.length} 次创作</small></header>
      {partial && <img className="ic-partial" alt="生成预览" src={partial} />}
      {!rows.length && <div className="ic-empty"><Icon name="image" /><strong>在这里预览生成结果</strong><span>输入提示词，或添加参考图继续创作</span></div>}
      {rows.slice(0, shown).map(row => <article key={row.id}>
        <div className="ic-bar"><strong>{states[row.status]} · {row.completed}/{row.count}</strong>
          <button disabled={locked} onClick={() => reuse(row)}>{row.status === 'done' ? '复用参数' : '重试'}</button></div>
        <p>{row.prompt}</p><small>{label(row.model)} · {row.ratio} · {row.tier} · {row.refs.length} 张参考图</small>
        <div className="ic-grid">{row.outputs.map((id, i) => <div key={id+i}>
          <button className="ic-thumb" aria-label="放大图片" disabled={locked} onClick={() => useOutput(id, url => { setZoom(url); dialog.current?.showModal() })}><Thumbnail id={id} /></button>
          <div className="ic-actions">
            <button disabled={locked} onClick={() => useOutput(id, url => { const a = document.createElement('a'); a.href = url; a.download = imageFile(url).name; a.click() })}>下载原图</button>
            <button disabled={locked} onClick={() => useOutput(id, url => setRefs([url]))}>作为参考图</button>
            <button disabled={locked} onClick={() => useOutput(id, url => props.onEdit(imageFile(url)))}>编辑图片</button>
            <button disabled={locked} onClick={() => useOutput(id, url => props.onVideo(imageFile(url), row.prompt))}>图生视频</button>
          </div>
          {row.unbound.includes(id) && <button disabled={locked} onClick={() => action(async () => {
            await bindImage(props, id)
            save({ ...row, unbound: row.unbound.filter(value => value !== id) })
          }, '绑定失败，请检查项目和本机素材。')}>未加入项目 · 重新绑定</button>}
        </div>)}</div>
        {row.status === 'done' && !row.unbound.length && <small>已保存到本机库并加入项目素材</small>}
      </article>)}
      {rows.length > shown && <button onClick={() => setShown(shown + 12)}>加载更多创作</button>}
    </div>
    <dialog ref={dialog} onClose={() => setZoom('')} aria-label="查看原图">
      <button onClick={() => dialog.current?.close()}>关闭预览</button>{zoom && <img alt="生成原图" src={zoom} />}
    </dialog>
  </div>
}
