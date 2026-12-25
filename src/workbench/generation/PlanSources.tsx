import { useEffect, useState } from 'react'
import type { Identity } from './CreativePlan'
import type { DocumentEntry } from '../runtime/contracts'
import type { AssetLink } from '../media/assets'
import { restoreAssetMetadata } from '../media/history'
import { readProjectOriginal } from '../media/original'
import { imageFile } from './imageCreation'

export type Reference = { assetId: string; group: number }
type Item = Reference & { cover?: string; label: string; storage: AssetLink['storage'] }
export async function projectFile(
  { session, task, project }: Identity,
  reference: Reference,
  signal: AbortSignal,
) {
  const list = () => window.workbench!.listProjectAssets(session, task, reference.group)
  const link = (await list()).items.find((i) => i.projectId === project && i.assetId === reference.assetId)
  if (!link) throw Error()
  const data = await readProjectOriginal(link, list, signal)
  if (!data || signal.aborted) throw Error()
  if (typeof data === 'string') return imageFile(data)
  return new File([data], '项目视频.' + data.type.split('/')[1].split(';')[0], { type: data.type })
}
export function PlanSources({
  identity,
  disabled,
  append,
  choose,
  video,
  selected,
}: {
  identity: Identity
  disabled: boolean
  append?: (text: string) => boolean
  choose?: (ref?: Reference) => void
  video?: boolean
  selected?: Reference
}) {
  const { session, task, project } = identity
  const [open, toggle] = useState(false)
  const [group, page] = useState(0)
  const [more, next] = useState(false)
  const [items, setItems] = useState<Item[]>()
  const [docs, setDocs] = useState<DocumentEntry[]>()
  const [error, warn] = useState('')
  const [reading, setReading] = useState(false)
  const [text, setText] = useState('')
  useEffect(() => {
    if (!open) return
    const abort = new AbortController()
    const { signal } = abort
    const urls: string[] = []
    async function load() {
      warn('')
      setItems(undefined)
      setDocs(undefined)
      next(false)
      if (append) {
        const entries = await window.workbench!.projectDocuments(session, task, project, { kind: 'list' })
        if (!signal.aborted) setDocs(entries)
        return
      }
      const entries = await window.workbench!.listProjectAssets(session, task, group)
      const batch: Item[] = []
      for (const link of entries.items) {
        if (signal.aborted) return
        if (!video && link.storage === 'media') continue
        const original = await restoreAssetMetadata(link, project, signal, true).catch(() => null)
        if (!original || signal.aborted) continue
        const cover =
          typeof original.preview === 'string'
            ? original.preview
            : original.preview
              ? URL.createObjectURL(original.preview)
              : undefined
        if (cover?.startsWith('blob:')) urls.push(cover)
        batch.push({
          assetId: link.assetId,
          group,
          storage: link.storage,
          cover,
          label: `${link.storage === 'images' ? '图片' : '视频'} ${original.width} × ${original.height}`,
        })
      }
      if (!signal.aborted) {
        setItems(batch)
        next(entries.more)
      }
    }
    void load().catch(() => {
      if (!signal.aborted) warn('无法读取项目内容，请重新打开。')
    })
    return () => {
      abort.abort()
      urls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [session, task, project, open, group, video, !!append])
  return (
    <div className="wb-tools">
      <button disabled={disabled} aria-expanded={open} onClick={() => toggle(!open)}>
        {open ? '收起引用' : append ? '引用项目文件' : selected ? '更换项目素材' : '引用项目素材'}
      </button>
      {selected && (
        <>
          <small>已选项目{selected.assetId.startsWith('media:') ? '视频' : '图片'} · 执行前复核原件</small>
          <button disabled={disabled} onClick={() => choose?.()}>
            解除引用
          </button>
        </>
      )}
      {open && (
        <fieldset className="wb-sources" disabled={disabled}>
          {error ? <span role="alert">{error}</span> : !items && !docs ? '读取中…' : null}
          {docs?.length === 0 && '请先在素材库导入项目文件。'}
          {docs?.map((d) => (
            <button
              key={d.ref}
              disabled={reading}
              onClick={async () => {
                setReading(true)
                setText('')
                warn('')
                try {
                  const doc = await window.workbench!.projectDocuments(session, task, project, {
                    kind: 'read',
                    ref: d.ref,
                  })
                  setText(doc.text.slice(0, 4000))
                } catch {
                  warn('文件无法读取，请重新选择。')
                } finally {
                  setReading(false)
                }
              }}
            >
              {d.name} · {d.length} 字
            </button>
          ))}
          {append && text && (
            <>
              <small>可编辑摘录，最多显示前 4000 字。加入目标后，请在请求模型前检查内容。</small>
              <textarea
                aria-label="文件摘录"
                value={text}
                maxLength={4000}
                onChange={(e) => setText(e.target.value)}
              />
              <button
                onClick={() => {
                  if (!append(text)) return
                  toggle(false)
                  setText('')
                }}
              >
                加入创作目标
              </button>
            </>
          )}
          {items?.length === 0 && '本组没有可用素材。'}
          {items?.map(({ assetId, group, cover, label }) => (
            <button
              key={assetId}
              aria-pressed={selected?.assetId === assetId}
              onClick={() => {
                choose?.({ assetId, group })
                toggle(false)
              }}
            >
              {cover && <img src={cover} alt="" />}
              {label}
            </button>
          ))}
          {group > 0 && <button onClick={() => page(group - 1)}>上一组</button>}
          {more && <button onClick={() => page(group + 1)}>下一组</button>}
        </fieldset>
      )}
    </div>
  )
}
