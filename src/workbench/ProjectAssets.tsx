import { useEffect, useState } from 'react'
import { restoreAssetMetadata } from './media/history'

type Asset = NonNullable<Awaited<ReturnType<typeof restoreAssetMetadata>>>
type Page = { items: Asset[], missing: number, more: boolean }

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

export function ProjectAssets({ session, task, projectId }: { session: string, task: string, projectId: string }) {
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
    </figure>)}
    <div className="ats-folder-buttons">
      {index > 0 && <button onClick={() => show(index - 1)}>上一组素材</button>}
      {result?.more && <button onClick={() => show(index + 1)}>下一组素材</button>}
      <button disabled={!page} onClick={() => show(index)}>刷新素材</button>
    </div>
  </section>
}
