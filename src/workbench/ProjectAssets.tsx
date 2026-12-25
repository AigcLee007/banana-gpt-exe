import type { CreateFromText } from './DialogueActions'
import { decodePhoto } from './creation/photo'
import { indexBoundVideo } from './media/indexBoundVideo'
import { dbTransaction } from '../lib/db'
import { useEffect, useRef, useState } from 'react'
import { restoreAssetMetadata } from './media/history'
import { readProjectOriginal } from './media/original'
import { matchesLibrary, Organize, useLibrary } from './ProjectLibrary'

type Asset = NonNullable<Awaited<ReturnType<typeof restoreAssetMetadata>>>
type Page = { items: (Asset & { group: number })[], missing: number, more: boolean }

type Scope = { create?: CreateFromText, editPhoto?: (image: ImageBitmap) => void, session: string, task: string, projectId: string }

function Original({ create, editPhoto, asset, projectId, session, task, index }: Scope & { asset: Asset, index: number }) {
  const [src, setSrc] = useState<string | null>()
  const player = useRef<HTMLVideoElement>(null)
  const download = useRef<AbortController | null>(null)
  const [saving, setSaving] = useState(false)
  useEffect(() => () => download.current?.abort(), [asset, projectId, session, task, index])
  const [editError, setEditError] = useState('')
  async function save(edit: boolean | 'image' | 'video' = false) {
    if (download.current) return
    const controller = new AbortController()
    download.current = controller
    setSaving(true)
    try {
      const list = () => window.workbench!.listProjectAssets(session, task, index)
      const original = await readProjectOriginal({ ...asset, projectId }, list, controller.signal)
      if (controller.signal.aborted) return
      if (!original) return setSrc(null)
      const mime = typeof original === 'string' ? original.slice(5).split(';', 1)[0] : original.type.split(';', 1)[0]
      if (edit && typeof original === 'string') {
        if (original.length > 28_000_000) return setEditError('请选择 20 MB 内的图片。')
        const bytes = Uint8Array.from(atob(original.split(',')[1]),ch => ch.charCodeAt(0))
        const file = new File([bytes],`project.${mime.split('/')[1]}`,{type:mime})
        if (typeof edit === 'string') return create?.(edit, '', file)
        const photo = await decodePhoto(file).catch(() => null)
        if (controller.signal.aborted) photo?.close()
        else if (photo && editPhoto) editPhoto(photo)
        else setEditError('请使用可读取的 PNG、JPEG 或 WebP，最大 20 MB、3200 万像素。')
        return
      }
      const type = mime.toLowerCase().split('/')[1]
      const link = document.createElement('a')
      link.download = `项目素材-${asset.width}x${asset.height}.${type === 'quicktime' ? 'mov' : type}`
      const url = typeof original === 'string' ? original : URL.createObjectURL(original)
      link.href = url
      if (original instanceof Blob) window.setTimeout(() => URL.revokeObjectURL(url), 30000)
      link.click()
    } catch {
      if (!controller.signal.aborted) setSrc(null)
    } finally {
      download.current = null
      if (!controller.signal.aborted) setSaving(false)
    }
  }
  useEffect(() => {
    const video = player.current
    if (!video) return
    return () => {
      video.pause()
      video.removeAttribute('src')
      video.load()
    }
  }, [src])
  useEffect(() => {
    const controller = new AbortController()
    let url: string | undefined
    const list = () => window.workbench!.listProjectAssets(session, task, index)
    readProjectOriginal({ ...asset, projectId }, list, controller.signal).then(value => {
      if (controller.signal.aborted) return
      if (value instanceof Blob) {
        url = URL.createObjectURL(value)
        setSrc(url)
      } else setSrc(value)
    }).catch(() => { if (!controller.signal.aborted) setSrc(null) })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [asset, projectId, session, task, index])
  if (!src) return <span role="status">{src === null ? '原件暂不可用，请刷新素材。' : '正在读取原件…'}</span>
  return <>{asset.storage === 'images'
    ? <img className="ats-original" src={src} alt="项目原图" onError={() => setSrc(null)} />
    : <video ref={player} className="ats-original" src={src} aria-label="项目视频" controls playsInline preload="metadata" onError={() => setSrc(null)} />}
    <button disabled={saving} onClick={() => save()}>{saving ? '正在核对原件…' : '下载原件'}</button>
    {editPhoto && asset.storage === 'images' && <button disabled={saving} onClick={() => save(true)}
      title="替换当前任务画布的背景，保留原件">用作画布背景</button>}
    {create && asset.storage === 'images' && <>
      <button disabled={saving} onClick={() => save('image')}>用作参考图</button>
      <button disabled={saving} onClick={() => save('video')}>用作视频首帧</button>
    </>}
    {editError && <small role="alert">{editError}</small>}
  </>
}

function Cover({ preview }: Pick<Asset, 'preview'>) {
  const [url, setUrl] = useState<string>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!(preview instanceof Blob)) return
    const src = URL.createObjectURL(preview)
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [preview])
  const src = typeof preview === 'string' ? preview : url
  return src && !failed ? <img src={src} alt="" onError={() => setFailed(true)} /> : <span>暂无预览</span>
}

type Candidate = NonNullable<Awaited<ReturnType<NonNullable<Window['workbench']>['previewLocalAsset']>>> & { id: string }

function LocalPicker({ session, task, projectId, done }: Scope & { done: (page?: number, added?: boolean) => void }) {
  const [storage, setStorage] = useState<'images' | 'media'>('images')
  const [history, setHistory] = useState<IDBValidKey[]>([])
  const [group, setGroup] = useState<{ items: Candidate[], skipped: number, next?: IDBValidKey } | 'error'>()
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    async function load() {
      const after = history[history.length - 1]
      const keys = await dbTransaction(storage, 'readonly', store =>
        store.getAllKeys(after !== undefined ? IDBKeyRange.lowerBound(after, true) : undefined, 7))
      const items: Candidate[] = []
      for (const id of keys.slice(0, 6)) {
        if (!active) return
        if (typeof id !== 'string') continue
        const result = await window.workbench!.previewLocalAsset(storage, id).catch(() => null)
        if (result) items.push({ ...result, id })
      }
      if (active) setGroup({ items, skipped: Math.min(6, keys.length) - items.length, next: keys.length > 6 ? keys[5] : undefined })
    }
    load().catch(() => { if (active) setGroup('error') })
    return () => { active = false }
  }, [storage, history])
  function change(next: typeof storage, pages: IDBValidKey[]) {
    setStorage(next)
    setHistory(pages)
    setGroup(undefined)
    setFailed(false)
  }
  async function add(item: Candidate) {
    setSaving(true)
    try {
      const result = await window.workbench!.bindProjectAsset(session, task, projectId, storage, item.id, item.digest)
      if (storage === 'media') await indexBoundVideo(item).catch(() => undefined)
      done(result.page, result.added)
    } catch {
      setSaving(false)
      setFailed(true)
    }
  }
  return <div role="group" aria-label="选择本机素材">
    <p>从客户端本机库选择，只添加引用，不上传原件。单项最多 128 MB。</p>
    <div className="ats-folder-buttons">
      <button disabled={saving} aria-pressed={storage === 'images'} onClick={() => change('images', [])}>本机图片</button>
      <button disabled={saving} aria-pressed={storage === 'media'} onClick={() => change('media', [])}>本机视频</button>
      <button disabled={saving} onClick={() => done()}>取消</button>
    </div>
    <div className="ats-folder-buttons">
      <span>第 {history.length + 1} 组{group && group !== 'error' ? ` · 可添加 ${group.items.length} 项` : ''}</span>
      {history.length > 1 && <button disabled={saving} onClick={() => change(storage, [])}>返回首组</button>}
      <button disabled={saving || !group} onClick={() => change(storage, [...history])}>刷新本组</button>
    </div>
    {failed && <div role="alert">未能添加。请确认原件仍可用，重新选择后再试。</div>}
    {saving && <div role="status">正在核对原件…</div>}
    {!group ? '正在读取本机素材…' : group === 'error' ? '本机库读取失败，请重新选择。' : <>
      {!group.items.length && <p>本组没有可添加的{storage === 'images' ? '图片' : '视频'}。</p>}
      {group.skipped > 0 && <p role="status">本组跳过 {group.skipped} 项。受限、已移除、超出大小上限或无法解码的素材不可添加。</p>}
      {group.items.map(item => <figure key={item.id}>
        <img src={item.preview} alt="本机素材缩略图" />
        <figcaption>{item.width} × {item.height}{item.durationMs && ` · ${item.durationMs / 1000} 秒`}</figcaption>
        <button disabled={saving} onClick={() => add(item)}>添加到项目</button>
      </figure>)}
      <div className="ats-folder-buttons">
        {history.length > 0 && <button disabled={saving} onClick={() => change(storage, history.slice(0, -1))}>上一组</button>}
        {group.next !== undefined && <button disabled={saving} onClick={() => change(storage, [...history, group.next!])}>下一组</button>}
      </div>
    </>}
  </div>
}

export function ProjectAssets(scope: Scope) {
  const library = useLibrary()
  return <AssetPage key={JSON.stringify([scope.session, scope.task, scope.projectId, library?.query.trim(), library?.favorite, library?.category])} {...scope} />
}

function RemoveLink({ session, task, projectId, assetId, done }: Scope & { assetId: string, done: () => void }) {
  const [state, setState] = useState<'closed' | 'confirm' | 'saving' | 'failed'>('closed')
  async function remove() {
    setState('saving')
    try {
      if (await window.workbench!.removeProjectAsset(session, task, projectId, assetId)) done()
      else setState('failed')
    } catch { setState('failed') }
  }
  return <div className="ats-folder-buttons">
    {state === 'closed' ? <button onClick={() => setState('confirm')}>移出项目</button> : <>
      <span>{state === 'failed' ? '移出失败，请刷新重试。' : '仅解除本项目引用，保留本机原件。'}</span>
      <button disabled={state === 'saving'} onClick={() => setState('closed')}>取消</button>
      <button disabled={state === 'saving'} onClick={remove}>确认移出</button>
    </>}
  </div>
}

function AssetPage({ create, editPhoto, session, task, projectId }: Scope) {
  const library = useLibrary()
  const query = library?.query.trim() ?? ''
  const favorite = !!library?.favorite
  const category = library?.category ?? null
  const search = query || favorite || category !== null ? library?.notes : undefined
  const [filter, setFilter] = useState<'all' | Asset['storage']>('all')
  const [picking, setPicking] = useState(false)
  const [selected, select] = useState<string>()
  const [index, setIndex] = useState(0)
  const [revision, refresh] = useState(0)
  const [page, setPage] = useState<Page | 'error'>()
  const scan = useRef<AbortController | null>(null)
  const [checking, setChecking] = useState(false)
  const [report, setReport] = useState('')
  useEffect(() => () => scan.current?.abort(), [])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      const items: Page['items'] = []
      const seen = new Set<string>()
      let missing = 0, skip = index * 12
      for (let group = search ? 0 : index; !signal.aborted; group++) {
        const links = await window.workbench!.listProjectAssets(session, task, group)
        const before = seen.size
        for (const link of links.items) {
          if (signal.aborted) return
          if (link.projectId !== projectId || link.removedAt != null) continue
          if (search && seen.has(link.assetId)) continue
          seen.add(link.assetId)
          const id = `media:${link.assetId}`
          if (favorite && !search?.get(id)?.favorite) continue
          if (category !== null && (search?.get(id)?.category ?? '') !== category) continue
          const asset = await restoreAssetMetadata(link, projectId, signal, true).catch(() => null)
          if (signal.aborted) return
          if (!asset) { missing++; continue }
          if (search) {
            const description = `${asset.storage === 'images' ? '图片' : '视频'} ${asset.mime} ${asset.width}x${asset.height}`
            if (!matchesLibrary(search, id, query, favorite, description)) continue
            if (skip > 0) { skip--; continue }
            if (items.length === 12) return setPage({ items, missing, more: true })
          }
          items.push({ ...asset, group })
        }
        if (signal.aborted) return
        if (!search || !links.more) return setPage({ items, missing, more: links.more })
        if (seen.size === before) throw Error('No progress')
      }
    }
    const start = () => load().catch(() => { if (!signal.aborted) setPage('error') })
    if (!search) void start()
    else {
      setPage(undefined)
      const timer = setTimeout(start, 180)
      return () => { clearTimeout(timer); controller.abort() }
    }
    return () => controller.abort()
  }, [session, task, projectId, index, revision, query, favorite, category, search])
  function show(next: number) {
    select(undefined)
    setPage(undefined)
    setIndex(next)
    refresh(value => value + 1)
  }
  async function checkAll() {
    if (scan.current) {
      scan.current.abort()
      scan.current = null
      setChecking(false)
      setReport('已停止检查')
      return
    }
    const controller = new AbortController()
    scan.current = controller
    setChecking(true)
    const { signal } = controller
    const seen = new Set<string>()
    let missing = 0
    select(undefined)
    setReport('正在检查项目素材…')
    try {
      for (let group = 0; !signal.aborted; group++) {
        const links = await window.workbench!.listProjectAssets(session, task, group)
        const before = seen.size
        for (const link of links.items) {
          if (signal.aborted) return
          if (link.projectId !== projectId || link.removedAt != null || seen.has(link.assetId)) continue
          seen.add(link.assetId)
          // Process one local source at a time. Keep only counts, never a second gallery.
          const asset = await restoreAssetMetadata(link, projectId, signal, true).catch(() => null)
          if (signal.aborted) return
          if (!asset) missing++
          setReport(`正在检查，已检查 ${seen.size} 项，${missing} 项暂不可用`)
        }
        if (!links.more) break
        if (seen.size === before) throw Error('No progress')
      }
      if (signal.aborted) return
      scan.current = null
      setChecking(false)
      setReport(`全项目已检查 ${seen.size} 项，${missing} 项暂不可用`)
      show(index)
    } catch {
      if (signal.aborted) return
      scan.current = null
      setChecking(false)
      setReport('检查未完成，请刷新后重试。')
    }
  }
  const result = page === 'error' ? undefined : page
  const visible = result?.items.filter(item => filter === 'all' || item.storage === filter)
  return <section className="ats-task-snippets ats-project-assets" aria-label="项目素材">
    <h3>项目素材</h3>
    {picking ? <LocalPicker session={session} task={task} projectId={projectId} done={(target, added) => {
      setPicking(false)
      if (target != null) {
        if (search) library?.reset()
        setFilter('all')
        setReport(added ? '已添加到当前项目' : '当前项目已有这项素材')
        show(target)
      }
    }} /> : <>
    {window.workbench?.bindProjectAsset && <div className="ats-folder-buttons">
      <button disabled={checking} onClick={() => { select(undefined); setPicking(true) }}>从本机添加</button>
    </div>}
    {report && <div role="status">{report}</div>}
    <div role="status">
      {!page ? '正在读取项目素材…' : page === 'error' ? '读取失败，请刷新重试。' :
        page.missing ? `${search ? '检索时有' : '本组有'} ${page.missing} 项素材暂不可用` :
        !page.items.length ? (index ? '本组已清空' : search ? '没有匹配的项目素材' : '当前项目暂无绑定素材') : null}
    </div>
    {!!result?.missing && <p>原件可能已移除、访问受限或无法读取。请核对本机库后刷新，项目引用仍保留。</p>}
    {result && (result.items.length > 0 || index > 0 || result.more) && <div role="group" aria-label="筛选本组素材" className="ats-folder-buttons">
      <span>{search && '全项目匹配 · '}第 {index + 1} 组</span>
      {(['all', 'images', 'media'] as const).map(mode => <button key={mode} disabled={checking}
        aria-pressed={filter === mode} onClick={() => { select(undefined); setFilter(mode) }}>
        {mode === 'all' ? '本组全部' : mode === 'images' ? '只看图片' : '只看视频'} · {result.items.filter(item => mode === 'all' || item.storage === mode).length}
      </button>)}
    </div>}
    {result && result.items.length > 0 && !visible?.length && <p role="status">本组没有匹配的素材，请切换类型或翻组。</p>}
    {visible?.map(asset => {
      const id = `media:${asset.assetId}`
      const alias = library?.notes.get(id)?.name
      const kind = asset.storage === 'images' ? '图片' : '视频'
      return <figure key={asset.assetId}>
      <Cover preview={asset.preview} />
      <figcaption>{alias && <strong>{alias}<br /></strong>}{kind} · {asset.width} × {asset.height}
        {asset.durationMs != null && ` · ${asset.durationMs / 1000} 秒`}</figcaption>
      <button disabled={checking} aria-expanded={selected === asset.assetId} onClick={() => select(selected === asset.assetId ? undefined : asset.assetId)}>
        {selected === asset.assetId ? '收起预览' : asset.storage === 'images' ? '查看原图' : '预览视频'}
      </button>
      <Organize id={id} kind={asset.storage === 'images' ? 'image' : 'video'} label={alias || kind} read={async (signal, currentName) => {
        const original = await readProjectOriginal({ ...asset, projectId },
          () => window.workbench!.listProjectAssets(session, task, asset.group), signal)
        if (!original || signal.aborted) return null
        const blob = typeof original === 'string'
          ? new Blob([Uint8Array.from(atob(original.split(',')[1]), ch => ch.charCodeAt(0))], { type: original.slice(5).split(';')[0] })
          : original
        const ext = blob.type.split(';')[0].split('/')[1]
        return { blob, name: `${currentName || kind}.${ext === 'quicktime' ? 'mov' : ext}` }
      }} />
      {selected === asset.assetId && <>
        <Original create={create} editPhoto={editPhoto} asset={asset} session={session} task={task} projectId={projectId} index={asset.group} />
        {window.workbench?.removeProjectAsset && <RemoveLink session={session} task={task} projectId={projectId}
          assetId={asset.assetId} done={() => {
            library?.choose(id)
            library?.update(id)
            setReport('已移出项目，本机原件保留')
            show(index > 0 && result?.items.length === 1 && !result.more ? index - 1 : index)
          }} />}
      </>}
    </figure>})}
    <div className="ats-folder-buttons">
      {index > 0 && <button disabled={checking} onClick={() => show(index - 1)}>上一组素材</button>}
      {result?.more && <button disabled={checking} onClick={() => show(index + 1)}>下一组素材</button>}
      <button disabled={!page || checking} onClick={() => { setReport(''); show(index) }}>刷新素材</button>
      {result && (index > 0 || result.items.length + result.missing > 0) &&
        <button onClick={checkAll}>{checking ? '停止检查' : '检查全部素材'}</button>}
    </div>
    </>}
  </section>
}
