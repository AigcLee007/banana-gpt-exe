import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { zipSync } from 'fflate'
import type { CreateFromText } from './DialogueActions'
import { decodePhoto } from './creation/photo'
import './projectLibrary.css'

type Note = { category: string, name: string, tags: string[], favorite: boolean }
type Notes = Map<string, Note>
type Source = { kind: 'image' | 'video' | 'document', read: (signal: AbortSignal, alias: string) => Promise<{ name: string, blob: Blob } | null> }
const empty: Note = { category: '', name: '', tags: [], favorite: false }

function load(key: string) {
  const notes: Notes = new Map()
  if (!key) return notes
  try {
    const rows = JSON.parse(localStorage.getItem(key) ?? '[]')
    for (const [id, value] of rows) {
      if (typeof id === 'string' && typeof value?.name === 'string' && value.name.length <= 60 &&
        typeof value.favorite === 'boolean' && Array.isArray(value.tags) && value.tags.length <= 8 &&
        value.tags.every((t: unknown) => typeof t === 'string' && t.length <= 24)) {
        const category = typeof value.category === 'string' && value.category.length <= 24 ? value.category.trim() : ''
        notes.set(id, { name: value.name, favorite: value.favorite, tags: value.tags, category })
      }
    }
  } catch { /* Corrupt annotations do not block access to project files. */ }
  return notes
}

export function matchesLibrary(notes: Notes, id: string, query: string, favorite: boolean, description: string, category: string | null = null) {
  const note = notes.get(id) ?? empty
  if (favorite && !note.favorite) return false
  if (category !== null && category !== note.category) return false
  const text = [description, note.name, note.category, ...note.tags].join(' ').toLowerCase()
  return query.toLowerCase().split(/\s+/).every(word => text.includes(word))
}

function splitTags(value: string) {
  return [...new Set(value.split(/[\s,，#]+/).filter(Boolean))]
}

function useOrganizer(key: string) {
  const [notes, setNotes] = useState(() => load(key))
  const [warning, setWarning] = useState('')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<string | null>(null)
  const [favorite, setFavorite] = useState(false)
  const [selected, setSelected] = useState(new Map<string, Source>())
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const current = useRef<AbortController | null>(null)
  useEffect(() => () => current.current?.abort(), [])
  const latest = useRef(notes)
  function change(ids: Iterable<string>, edit: (note: Note) => Note | undefined, message = '') {
    const next = new Map(latest.current)
    for (const id of ids) {
      const note = edit(next.get(id) ?? empty)
      if (note && (note.tags.length > 8 || note.tags.some(tag => tag.length > 24))) {
        return setStatus('未更改任何项。每项最多 8 个标签，每个不超过 24 字符。')
      }
      if (note && (note.name || note.category || note.tags.length || note.favorite)) next.set(id, note)
      else next.delete(id)
    }
    latest.current = next
    setStatus(message)
    setNotes(next)
    if (!key) return setWarning('仅本次打开有效，账户分区不可用。')
    try {
      if (next.size) localStorage.setItem(key, JSON.stringify([...next]))
      else localStorage.removeItem(key)
      setWarning('')
    } catch { setWarning('无法保存本机整理信息，请检查可用空间。') }
  }
  function update(id: string, note?: Note) { change([id], () => note) }
  function batch(edit: (note: Note) => Note) { change(selected.keys(), edit, `已整理 ${selected.size} 项`) }
  function reset() { setQuery(''); setCategory(null); setFavorite(false) }
  function choose(id: string, source?: Source) {
    if (current.current) { current.current.abort(); setBusy(false) }
    setStatus('')
    setSelected(prev => {
      const next = new Map(prev)
      if (source) next.set(id, source)
      else next.delete(id)
      return next
    })
  }
  const sources = [...selected.values()]
  const picture = sources.find(source => source.kind === 'image')
  const documentSource = sources.find(source => source.kind === 'document')
  const canCombine = selected.size === 2 && !!picture && !!documentSource
  async function combine(mode: 'image' | 'video', create: CreateFromText) {
    if (current.current || !canCombine) return
    const controller = new AbortController()
    const { signal } = controller
    current.current = controller
    setBusy(true)
    setStatus('正在核对文本和图片原件…')
    try {
      const doc = await documentSource.read(signal, '')
      if (!doc || signal.aborted) throw Error()
      const text = await doc.blob.text()
      if (signal.aborted) return
      const image = await picture.read(signal, '')
      if (!image || signal.aborted) throw Error()
      const file = new File([image.blob], image.name, { type: image.blob.type })
      const bitmap = await decodePhoto(file)
      bitmap.close()
      if (!signal.aborted) { setStatus(''); create(mode, text, file) }
    } catch {
      if (!signal.aborted) setStatus('无法组合，请重新选择可用文本和 20 MB、3200 万像素以内的 PNG、JPEG 或 WebP 图片。')
    } finally { current.current = null; if (!signal.aborted) setBusy(false) }
  }
  async function download() {
    if (current.current) return
    const controller = new AbortController()
    const { signal } = controller
    current.current = controller
    setBusy(true)
    const files: Record<string, Uint8Array> = {}
    let count = 0, bytes = 0
    try {
      for (const [id, source] of selected) {
        if (signal.aborted) return
        setStatus(`正在核对原件 ${count + 1} / ${selected.size}`)
        const item = await source.read(signal, notes.get(id)?.name ?? '')
        if (signal.aborted) return
        if (!item) throw Error()
        bytes += item.blob.size
        if (bytes > 128 * 1024 ** 2) return setStatus('总大小超过 128 MB，请分批下载。')
        const name = item.name.replace(/[\\/:*?"<>|\p{Cc}\p{Cf}]/gu, '_')
        files[`${++count}-${name}`] = new Uint8Array(await item.blob.arrayBuffer())
      }
      if (signal.aborted) return
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([new Uint8Array(zipSync(files, { level: 0 }))], { type: 'application/zip' }))
      link.download = '项目素材.zip'
      try { link.click() } finally { setTimeout(() => URL.revokeObjectURL(link.href), 30000) }
      setStatus(`已发起下载，共 ${count} 项`)
    } catch { if (!signal.aborted) setStatus('下载未完成，请刷新后重新选择可用原件。') }
    finally { current.current = null; if (!signal.aborted) setBusy(false) }
  }
  return { notes, update, batch, reset, canCombine, combine, category, setCategory, query, setQuery, favorite, setFavorite, selected, choose, busy, download, status, warning,
    clear() { setSelected(new Map()); setStatus('') } }
}

const Library = createContext<ReturnType<typeof useOrganizer> | null>(null)
export function useLibrary() { return useContext(Library) }

type Props = { owner?: string, project: string, children: ReactNode }
export function ProjectLibrary({ owner, project, children }: Props) {
  const storage = owner && project ? `ats:library:v1:${JSON.stringify([owner, project])}` : ''
  return <Panel key={JSON.stringify([owner, project])} storage={storage}>{children}</Panel>
}
function Panel({ storage, children }: { storage: string, children: ReactNode }) {
  const library = useOrganizer(storage)
  const { query, setQuery, favorite, setFavorite, busy, selected, clear, download, status, warning } = library
  const { category, setCategory, batch, reset } = library
  const categories = new Set([...library.notes.values()].map(note => note.category).filter(Boolean))
  if (category) categories.add(category)
  const [target, setTarget] = useState('')
  const [tags, setTags] = useState('')
  const additions = splitTags(tags)
  return <Library.Provider value={library}>
    <section aria-label="整理项目素材" className="ats-task-snippets ats-organizer">
      <div className="ats-folder-buttons">
        <input aria-label="搜索项目素材和文件" type="search" value={query} maxLength={100} placeholder="名称、分类、标签、格式或尺寸"
          onChange={e => setQuery(e.target.value)} />
        <select aria-label="按分类筛选" value={category === null ? 'all' : `:${category}`}
          onChange={e => setCategory(e.target.value === 'all' ? null : e.target.value.slice(1))}>
          <option value="all">全部分类</option><option value=":">未分类</option>
          {[...categories].sort().map(name => <option key={name} value={`:${name}`}>{name}</option>)}
        </select>
        <datalist id="ats-library-categories">{[...categories].map(name => <option key={name} value={name} />)}</datalist>
        <button aria-pressed={favorite} onClick={() => setFavorite(!favorite)}>只看收藏</button>
        {(favorite || query || category !== null) && <button onClick={reset}>重置筛选</button>}
      </div>
      {!!selected.size && <fieldset disabled={busy} className="ats-batch">
        <div className="ats-folder-buttons">
          <span>已选 {selected.size} 项（含隐藏项）</span>
          <button disabled={busy} onClick={download}>下载 ZIP</button>
          <button onClick={() => { clear(); setTarget(''); setTags('') }}>取消选择</button>
        </div>
        <div className="ats-folder-buttons">
          <button onClick={() => batch(note => ({ ...note, favorite: true }))}>批量收藏</button>
          <button onClick={() => batch(note => ({ ...note, favorite: false }))}>批量取消收藏</button>
        </div>
        <div className="ats-folder-buttons">
          <input aria-label="批量分类" list="ats-library-categories" placeholder="选择或新建分类" maxLength={24} value={target} onChange={e => setTarget(e.target.value)} />
          <button disabled={!target.trim() || target.trim() === '未分类'} onClick={() => batch(note => ({ ...note, category: target.trim() }))}>移入分类</button>
          <button onClick={() => batch(note => ({ ...note, category: '' }))}>移出分类</button>
        </div>
        <div className="ats-folder-buttons">
          <input aria-label="批量标签" placeholder="标签用空格分隔" maxLength={200} value={tags} onChange={e => setTags(e.target.value)} />
          <button disabled={!additions.length} onClick={() => batch(note => ({ ...note, tags: [...new Set([...note.tags, ...additions])] }))}>添加标签</button>
          <button disabled={!additions.length} onClick={() => batch(note => ({ ...note, tags: note.tags.filter(tag => !additions.includes(tag)) }))}>移除标签</button>
        </div>
        <small>整理信息以明文保存在本机，请勿填写敏感信息。选中一张图片和一份文本可组合创作。</small>
      </fieldset>}
      {status && <small role="status">{status}</small>}
      {warning && <small role="alert">{warning}</small>}
    </section>
    {children}
  </Library.Provider>
}

export function Organize({ id, label, kind, read }: { id: string, label: string } & Source) {
  const library = useLibrary()
  const [editing, setEditing] = useState(false)
  if (!library) return null
  const { notes, update, selected, choose, busy, setQuery } = library
  const note = notes.get(id) ?? empty
  return <div className="ats-organize">
    <div className="ats-folder-buttons">
      <label><input type="checkbox" aria-label={`选择${label}`} checked={selected.has(id)} disabled={busy}
        onChange={e => choose(id, e.target.checked ? { kind, read } : undefined)} /> 选择</label>
      <button aria-pressed={note.favorite} onClick={() => update(id, { ...note, favorite: !note.favorite })}>{note.favorite ? '取消收藏' : '收藏'}</button>
      <button aria-expanded={editing} onClick={() => setEditing(!editing)}>名称与标签</button>
      {note.category && <button onClick={() => library.setCategory(note.category)}>分类 · {note.category}</button>}
      {note.tags.map(tag => <button key={tag} onClick={() => setQuery(tag)}>#{tag}</button>)}
    </div>
    {editing && <form key={JSON.stringify([note.category, note.tags])} onSubmit={e => {
      e.preventDefault()
      const data = new FormData(e.currentTarget)
      const name = String(data.get('name')).trim()
      const tags = splitTags(String(data.get('tags')))
      const category = String(data.get('category')).trim()
      if (tags.length > 8 || tags.some(t => t.length > 24)) {
        const field = e.currentTarget.elements.namedItem('tags') as HTMLInputElement
        field.setCustomValidity('最多 8 个标签，每个不超过 24 字符')
        field.reportValidity()
        return
      }
      update(id, { ...note, name, tags, category: category === '未分类' ? '' : category })
      setEditing(false)
    }}>
      <input name="name" aria-label="显示名称" maxLength={60} placeholder="显示名称（留空恢复默认）" defaultValue={note.name} />
      <input name="category" aria-label="素材分类" list="ats-library-categories" maxLength={24} placeholder="分类（留空移出）" defaultValue={note.category} />
      <input name="tags" aria-label="素材标签" maxLength={200} placeholder="最多 8 个标签，用空格分隔" defaultValue={note.tags.join(' ')}
        onInput={e => e.currentTarget.setCustomValidity('')} />
      <small>整理信息以明文保存在本机，请勿填写敏感信息。</small>
      <div className="ats-folder-buttons"><button type="submit">保存整理</button><button type="button" onClick={() => setEditing(false)}>取消</button></div>
    </form>}
  </div>
}
