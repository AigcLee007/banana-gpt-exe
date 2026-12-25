import { useEffect, useRef, useState } from 'react'
import { restoreAssetMetadata } from './media/history'
import { readProjectOriginal } from './media/original'

type Asset = NonNullable<Awaited<ReturnType<typeof restoreAssetMetadata>>>
type Page = { items: Asset[], missing: number, more: boolean }

type Scope = { session: string, task: string, projectId: string }

function Original({ asset, projectId, session, task, index }: Scope & { asset: Asset, index: number }) {
  const [src, setSrc] = useState<string | null>()
  const player = useRef<HTMLVideoElement>(null)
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
  return asset.storage === 'images'
    ? <img className="ats-original" src={src} alt="项目原图" onError={() => setSrc(null)} />
    : <video ref={player} className="ats-original" src={src} aria-label="项目视频" controls playsInline preload="metadata" onError={() => setSrc(null)} />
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

export function ProjectAssets(scope: Scope) {
  return <AssetPage key={JSON.stringify([scope.session, scope.task, scope.projectId])} {...scope} />
}

function AssetPage({ session, task, projectId }: Scope) {
  const [selected, select] = useState<string>()
  const [index, setIndex] = useState(0)
  const [revision, refresh] = useState(0)
  const [page, setPage] = useState<Page | 'error'>()
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      const links = await window.workbench!.listProjectAssets(session, task, index)
      const items: Asset[] = []
      for (const link of links.items) {
        if (signal.aborted) return
        const asset = await restoreAssetMetadata(link, projectId, signal, true).catch(() => null)
        if (asset) items.push(asset)
      }
      if (!signal.aborted) setPage({ items, missing: links.items.length - items.length, more: links.more })
    }
    load().catch(() => { if (!signal.aborted) setPage('error') })
    return () => controller.abort()
  }, [session, task, projectId, index, revision])
  function show(next: number) {
    select(undefined)
    setPage(undefined)
    setIndex(next)
    refresh(value => value + 1)
  }
  const result = page === 'error' ? undefined : page
  return <section className="ats-task-snippets ats-project-assets" aria-label="项目素材">
    <h3>项目素材</h3>
    <div role="status">
      {!page ? '正在读取项目素材…' : page === 'error' ? '读取失败，请刷新重试。' :
        page.missing ? `${page.missing} 项素材暂不可用` : !page.items.length ? (index ? '本组已清空' : '当前项目暂无绑定素材') : null}
    </div>
    {result?.items.map(asset => <figure key={asset.assetId}>
      <Cover preview={asset.preview} />
      <figcaption>{asset.storage === 'images' ? '图片' : '视频'} · {asset.width} × {asset.height}
        {asset.durationMs != null && ` · ${asset.durationMs / 1000} 秒`}</figcaption>
      <button aria-expanded={selected === asset.assetId} onClick={() => select(selected === asset.assetId ? undefined : asset.assetId)}>
        {selected === asset.assetId ? '收起预览' : asset.storage === 'images' ? '查看原图' : '预览视频'}
      </button>
      {selected === asset.assetId && <Original asset={asset} session={session} task={task} projectId={projectId} index={index} />}
    </figure>)}
    <div className="ats-folder-buttons">
      {index > 0 && <button onClick={() => show(index - 1)}>上一组素材</button>}
      {result?.more && <button onClick={() => show(index + 1)}>下一组素材</button>}
      <button disabled={!page} onClick={() => show(index)}>刷新素材</button>
    </div>
  </section>
}
