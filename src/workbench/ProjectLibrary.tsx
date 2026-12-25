import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { zipSync } from 'fflate'
import './projectLibrary.css'

type Note = { name: string, tags: string[], favorite: boolean }
type Notes = Map<string, Note>
type Source = (signal: AbortSignal) => Promise<{ name: string, blob: Blob } | null>
const empty: Note = { name: '', tags: [], favorite: false }

function load(key: string) {
  const notes: Notes = new Map()
  if (!key) return notes
  try {
    const rows = JSON.parse(localStorage.getItem(key) ?? '[]')
    for (const [id, value] of rows) {
      if (typeof id === 'string' && typeof value?.name === 'string' && value.name.length <= 60 &&
        typeof value.favorite === 'boolean' && Array.isArray(value.tags) && value.tags.length <= 8 &&
        value.tags.every((t: unknown) => typeof t === 'string' && t.length <= 24)) notes.set(id, value)
    }
  } catch { /* Corrupt annotations do not block access to project files. */ }
  return notes
}

export function matchesLibrary(notes: Notes, id: string, query: string, favorite: boolean, description: string) {
  const note = notes.get(id) ?? empty
  if (favorite && !note.favorite) return false
  const text = [description, note.name, ...note.tags].join(' ').toLowerCase()
  return query.toLowerCase().split(/\s+/).every(word => text.includes(word))
}

function useOrganizer(key: string) {
  const [notes, setNotes] = useState(() => load(key))
  const [warning, setWarning] = useState('')
  const [query, setQuery] = useState('')
  const [favorite, setFavorite] = useState(false)
  const [selected, setSelected] = useState(new Map<string, Source>())
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const current = useRef<AbortController | null>(null)
  useEffect(() => () => current.current?.abort(), [])
  function update(id: string, note?: Note) {
    const next = new Map(notes)
    if (note && (note.name || note.tags.length || note.favorite)) next.set(id, note)
    else next.delete(id)
    setNotes(next)
    if (!key) return setWarning('仅本次打开有效，账户分区不可用。')
    try {
      if (next.size) localStorage.setItem(key, JSON.stringify([...next]))
      else localStorage.removeItem(key)
      setWarning('')
    } catch { setWarning('无法保存本机整理信息，请检查可用空间。') }
  }
  function choose(id: string, source?: Source) {
    setStatus('')
    setSelected(prev => {
      const next = new Map(prev)
      if (source) next.set(id, source)
      else next.delete(id)
      return next
    })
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
      for (const source of selected.values()) {
        if (signal.aborted) return
        setStatus(`正在核对原件 ${count + 1} / ${selected.size}`)
        const item = await source(signal)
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
  return { notes, update, query, setQuery, favorite, setFavorite, selected, choose, busy, download, status, warning,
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
  return <Library.Provider value={library}>
    <section aria-label="整理项目素材" className="ats-task-snippets ats-organizer">
      <div className="ats-folder-buttons">
        <input aria-label="搜索项目素材和文件" type="search" value={query} maxLength={100} placeholder="名称、标签、格式或尺寸"
          onChange={e => setQuery(e.target.value)} />
        <button aria-pressed={favorite} onClick={() => setFavorite(!favorite)}>只看收藏</button>
        {(favorite || query) && <button onClick={() => { setFavorite(false); setQuery('') }}>重置筛选</button>}
      </div>
      {!!selected.size && <div className="ats-folder-buttons">
        <span>已选 {selected.size} 项（含隐藏项）</span>
        <button disabled={busy} onClick={download}>下载 ZIP</button>
        <button disabled={busy} onClick={clear}>取消选择</button>
      </div>}
      {status && <small role="status">{status}</small>}
      {warning && <small role="alert">{warning}</small>}
    </section>
    {children}
  </Library.Provider>
}

export function Organize({ id, label, read }: { id: string, label: string, read: Source }) {
  const library = useLibrary()
  const [editing, setEditing] = useState(false)
  if (!library) return null
  const { notes, update, selected, choose, busy, setQuery } = library
  const note = notes.get(id) ?? empty
  return <div className="ats-organize">
    <div className="ats-folder-buttons">
      <label><input type="checkbox" aria-label={`选择${label}`} checked={selected.has(id)} disabled={busy}
        onChange={e => choose(id, e.target.checked ? read : undefined)} /> 选择</label>
      <button aria-pressed={note.favorite} onClick={() => update(id, { ...note, favorite: !note.favorite })}>{note.favorite ? '取消收藏' : '收藏'}</button>
      <button aria-expanded={editing} onClick={() => setEditing(!editing)}>名称与标签</button>
      {note.tags.map(tag => <button key={tag} onClick={() => setQuery(tag)}>#{tag}</button>)}
    </div>
    {editing && <form onSubmit={e => {
      e.preventDefault()
      const data = new FormData(e.currentTarget)
      const name = String(data.get('name')).trim()
      const tags = [...new Set(String(data.get('tags')).split(/[\s,，#]+/).filter(Boolean))]
      if (tags.length > 8 || tags.some(t => t.length > 24)) {
        const field = e.currentTarget.elements.namedItem('tags') as HTMLInputElement
        field.setCustomValidity('最多 8 个标签，每个不超过 24 字符')
        field.reportValidity()
        return
      }
      update(id, { ...note, name, tags })
      setEditing(false)
    }}>
      <input name="name" aria-label="显示名称" maxLength={60} placeholder="显示名称（留空恢复默认）" defaultValue={note.name} />
      <input name="tags" aria-label="素材标签" maxLength={200} placeholder="最多 8 个标签，用空格分隔" defaultValue={note.tags.join(' ')}
        onInput={e => e.currentTarget.setCustomValidity('')} />
      <small>名称与标签以明文保存在本机，请勿填写敏感信息。</small>
      <div className="ats-folder-buttons"><button type="submit">保存整理</button><button type="button" onClick={() => setEditing(false)}>取消</button></div>
    </form>}
  </div>
}
