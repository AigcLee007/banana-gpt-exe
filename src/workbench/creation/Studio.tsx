import { useCreationDraft } from '../generation/drafts'
import { getVideoMetadata } from '../../lib/videoDb'
import { storeClip } from './storeClip'
import { type Ref, useImperativeHandle, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { initial, paint, palettes, sizes, type Scene } from './scene'
import { decodePhoto } from './photo'
import { download, snapshot } from './output'
import { frame, play, motions, type Motion } from './motion'
import { record } from './record'
import { withDuration } from './duration'
import { Transport } from './Transport'
import './studio.css'

export type Mode = 'image' | 'video'
export type StudioHandle = { openPhoto: (image: ImageBitmap) => void }
type Props = {
  ref?: Ref<StudioHandle>
  mode?: Mode
  navigate: (next?: Mode) => void
  generate?: (mode: Mode) => void
  classic: (mode: Mode) => void
  identity?: { session: string; project: string; task: string }
  sendFrame?: (kind: Mode, text: string, file: File) => void
  draft: string
}
export function Studio({ ref, mode, navigate, classic, generate, draft, identity, sendFrame }: Props) {
  const [scene, setScene] = useState(initial)
  const [format, setFormat] = useState<'png'|'jpeg'>('png')
  const [motion, setMotion] = useState<Motion>('推进')
  const [seconds, setSeconds] = useState(3)
  const [progress, seek] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [clip, setClip] = useState<Blob>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  useLayoutEffect(() => { setClip(undefined); setNotice('') }, [scene, motion, seconds, format, mode])
  const job = useRef<AbortController | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const photo = useRef<ImageBitmap | undefined>(undefined)
  const video = mode === 'video'
  const [missingPhoto, setMissingPhoto] = useState(false)
  const form = { ...scene, photo: undefined, hasPhoto: missingPhoto || !!scene.photo, format, motion, seconds }
  const ready = useCreationDraft(identity ?? {session:'',project:'',task:''}, 'canvas', form, saved => {
    if (!Object.hasOwn(sizes, saved.ratio) || !Object.hasOwn(palettes, saved.palette) ||
      typeof saved.title !== 'string' || saved.title.length > 120 || !/^(#[0-9a-f]{6})?$/i.test(saved.solid) ||
      ![saved.x,saved.y,saved.position].every(n => Number.isFinite(n) && n >= 0 && n <= 100) ||
      !Number.isFinite(saved.scale) || saved.scale < 1 || saved.scale > 3 || !motions.includes(saved.motion) ||
      ![2,3,5,8,10].includes(saved.seconds) || !['png','jpeg'].includes(saved.format)) return
    const { ratio, palette, title, position, solid, scale, x, y } = saved
    setScene({ ratio, palette, title, position, solid, scale, x, y })
    setFormat(saved.format)
    setMotion(saved.motion)
    setSeconds(saved.seconds)
    setMissingPhoto(saved.hasPhoto === true)
  })
  const [width,height] = sizes[scene.ratio]
  function patch(values: Partial<Scene>) {
    setScene(prev => ({...prev,...values}))
    setNotice('')
  }
  useLayoutEffect(() => {
    if (!mode || !canvas.current || busy) return
    if (video) frame(canvas.current,scene,motion,progress)
    else paint(canvas.current,scene)
  },[scene,mode,motion,progress,busy,video])
  useEffect(() => {
    if (!playing || !video) return
    return play(seconds,progress,seek,() => setPlaying(false))
  },[playing,video,seconds])
  useLayoutEffect(() => {
    setPlaying(false)
    setBusy(false)
    setNotice('')
    return () => { job.current?.abort(); job.current = null }
  },[mode])
  useEffect(() => () => photo.current?.close(),[])
  useImperativeHandle(ref, () => ({ openPhoto(image) {
    replace(image)
    seek(0)
    navigate('image')
  }}))
  if (!mode) return null
  async function run(action: (signal: AbortSignal) => Promise<void>) {
    if (job.current) return
    const controller = job.current = new AbortController()
    setPlaying(false)
    setBusy(true)
    setNotice('')
    try { await action(controller.signal) }
    catch (error) {
      if (!controller.signal.aborted) setNotice(error instanceof Error ? error.message : '操作失败，请重试')
    } finally {
      if (job.current === controller) {
        job.current = null
        setBusy(false)
      }
    }
  }
  function replace(image?: ImageBitmap) {
    photo.current?.close()
    photo.current = image
    patch(missingPhoto && image ? {photo:image} : {photo:image,scale:1,x:50,y:50})
    setMissingPhoto(false)
  }
  function save() {
    void run(async signal => {
      const target = canvas.current!
      let blob: Blob
      if (video) {
        setClip(undefined)
        const preview = target.getContext('2d')!
        const encode = async () => {
          // A cancelled capture can still be draining. Give each encoder its own surface.
          const surface = document.createElement('canvas')
          surface.width = width
          surface.height = height
          const raw = await record(surface,seconds,t => {
            frame(surface,scene,motion,t)
            preview.drawImage(surface,0,0)
            seek(t)
          },signal)
          const result = await withDuration(raw,seconds)
          const meta = await getVideoMetadata(result)
          return meta.width === width && meta.height === height && meta.duration && Math.abs(meta.duration-seconds) <= .25
            ? result : undefined
        }
        let verified = await encode()
        if (signal.aborted) return
        if (!verified) {
          setNotice('录制不完整，正在本机重新编码…')
          verified = await encode()
        }
        if (!verified) throw new Error('未能完整录制，请保持窗口可见并重新导出。')
        blob = verified
      } else blob = await snapshot(target,format)
      if (!signal.aborted) {
        if (video) setClip(blob)
        download(blob)
        setNotice('已请求保存，请在下载位置确认文件。')
      }
    })
  }
  const kind = video ? '视频' : '图片'
  return <main className="ats-studio" aria-label={`本机${kind}创作`}>
    <header>
      <button onClick={() => navigate()}>← 返回工作台</button>
      <strong>{kind}创作</strong>
      {generate && <button onClick={() => generate(mode)}>AI {kind}生成</button>}
      <button onClick={() => navigate(video?'image':'video')}>{video?'编辑封面':'制作短片'} →</button>
    </header>
    <div className="ats-stage">
      <canvas ref={canvas} aria-label="作品预览" width={width} height={height} />
      <small>{width} × {height}　·　{video?'WebM 无声短片':format.toUpperCase()}　·　本机处理，无需扣费</small>
    </div>
    <aside>
      {missingPhoto && <p role="status">请重新导入背景照片以恢复构图。<button onClick={() => setMissingPhoto(false)}>改用色彩背景</button></p>}
      <fieldset disabled={busy || !ready}>
        <legend>画幅</legend>
        <div>{(Object.keys(sizes) as Scene['ratio'][]).map(r => <button key={r} aria-pressed={scene.ratio===r} onClick={() => patch({ratio:r})}>{r}</button>)}</div>
        <label className="ats-photo">{scene.photo?'更换照片':'＋ 导入照片'}<input aria-label="导入照片" type="file" accept="image/jpeg,image/png,image/webp" onChange={e => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void run(async signal => {
            const image = await decodePhoto(file)
            if (signal.aborted) image.close()
            else replace(image)
          })
        }}/></label>
        {scene.photo ? <>
          {(['scale','x','y'] as const).map((key,i) => <label key={key}>{['缩放','水平','垂直'][i]}
            <input type="range" min={i?0:1} max={i?100:3} step={i?1:.01} value={scene[key]} onChange={e => patch({[key]:e.target.valueAsNumber})} /></label>)}
          <button onClick={() => replace()}>移除照片</button>
        </> : <div>{(Object.keys(palettes) as Scene['palette'][]).map(p => <button key={p} title={p} aria-label={p} aria-pressed={!scene.solid && scene.palette===p}
          style={{background:`linear-gradient(135deg,${palettes[p].join(',')})`}} onClick={() => patch({palette:p,solid:''})} />)}
          <input type="color" aria-label="纯色背景" value={scene.solid || '#6348ca'} onChange={e => patch({solid:e.target.value})}/></div>}
        <div><span>画面文字</span> {draft.trim() && <button onClick={() => patch({title:Array.from(draft.trim()).slice(0,60).join('')})}>使用草稿前 60 字</button>}</div>
        <textarea aria-label="画面文字" rows={2} maxLength={120} placeholder="输入标题，可换行" value={scene.title} onChange={e => patch({title:e.target.value})}/>
        {!!scene.title && <label>位置<input type="range" min={0} max={100} value={scene.position} onChange={e => patch({position:e.target.valueAsNumber})}/></label>}
        {!video && <label>格式<select value={format} onChange={e => setFormat(e.target.value==='png'?'png':'jpeg')}><option value="png">PNG</option><option value="jpeg">JPEG</option></select></label>}
      </fieldset>
      {video && <Transport motion={motion} progress={progress} seconds={seconds} playing={playing} busy={busy} changeMotion={setMotion} changeSeconds={setSeconds}
        toggle={() => setPlaying(!playing)} seek={t => { setPlaying(false); seek(t) }} />}
      <footer>
        {sendFrame && !busy && <button disabled={!ready || missingPhoto} onClick={() => void run(async signal => {
          const blob = await snapshot(canvas.current!, 'png')
          if (!signal.aborted) sendFrame(mode, scene.title || draft, new File([blob], '画布.png', { type: blob.type }))
        })}>{video ? '用当前画面作视频首帧' : '用画布作参考图'}</button>}
        {busy ? <button onClick={() => job.current?.abort()}>取消处理</button> : <button className="ats-export" disabled={!ready || missingPhoto} onClick={save}>导出 {video?'WebM':format.toUpperCase()}</button>}
        {clip && !busy && <button onClick={() => void run(async signal => {
          await storeClip(clip,signal)
          if (!signal.aborted) {
            setClip(undefined)
            setNotice('已存入本机库。可在项目素材中选择“从本机添加”。')
          }
        })}>将导出的短片存入本机库</button>}
        {notice && <small role="status">{notice}</small>}
        <small>{identity ? '画布参数随任务保存，照片需重新导入。' : '切换任务或离开新版前请先导出。'}</small>
        <button onClick={() => classic(mode)}>经典{kind}编辑器</button>
      </footer>
    </aside>
  </main>
}
