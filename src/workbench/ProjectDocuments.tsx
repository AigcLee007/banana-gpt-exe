import { useEffect, useRef, useState } from 'react'
import type { DocumentEntry, ProjectDocument } from './runtime/contracts'
import type { CreateFromText } from './DialogueActions'
import './projectDocuments.css'
import { matchesLibrary, Organize, useLibrary } from './ProjectLibrary'

type Props = {
  session: string
  project: string
  task: string
  append: (text:string) => void
  create: CreateFromText
}
export function ProjectDocuments({session,project,task,append,create}:Props) {
  const library = useLibrary()
  const [entries,setEntries] = useState<DocumentEntry[]>([])
  const [opened,setOpened] = useState<ProjectDocument>()
  const [removing,setRemoving] = useState(false)
  const [pending,setPending] = useState(false)
  const [error,setError] = useState('')
  const serial = useRef(0)
  const input = useRef<HTMLInputElement>(null)
  const bridge = window.workbench!
  async function refresh(file?:File, remove?:string) {
    const id = ++serial.current
    setPending(true)
    setError('')
    setRemoving(false)
    try {
      if (file) {
        const office = /\.(docx|xlsx|pptx|pdf)$/i.test(file.name)
        if (!file.size || file.size > (office ? 8388608 : 131072)) {
          setError('请选择非空文件，办公文档最大 8 MiB，文本最大 128 KiB。')
          return
        }
        const bytes = new Uint8Array(await file.arrayBuffer())
        if (id !== serial.current) return
        const result = office ? await bridge.officeDocument(session,task,project,{kind:'read',name:file.name,bytes})
          : {text:new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
        if (id !== serial.current) return
        if (!result.text) { setError(result.error || '没有可用文字'); return }
        const name = office ? file.name.slice(0,96)+'.txt' : file.name
        await bridge.projectDocuments(session,task,project,{kind:'add',name,text:result.text})
      }
      if (remove) {
        const removed = await bridge.projectDocuments(session,task,project,{kind:'remove',ref:remove})
        if (!removed) throw Error()
        if (id !== serial.current) return
        library?.choose(`doc:${remove}`)
        library?.update(`doc:${remove}`)
      }
      if (id !== serial.current) return
      setOpened(undefined)
      const rows = await bridge.projectDocuments(session,task,project,{kind:'list'})
      if (id === serial.current) setEntries(rows)
    } catch {
      if (id === serial.current) setError(file ? '无法添加。请检查格式、大小、文件名或敏感信息。' : '文件列表暂不可用，请刷新。')
    } finally { if (id === serial.current) setPending(false) }
  }
  useEffect(() => {
    void refresh()
    return () => { serial.current++ }
  },[session,project,task])
  async function open(ref:string) {
    const id = ++serial.current
    setRemoving(false)
    setOpened(undefined)
    setError('')
    if (opened?.ref === ref) return
    try {
      const item = await bridge.projectDocuments(session,task,project,{kind:'read',ref})
      if (id === serial.current) setOpened(item)
    } catch { if (id === serial.current) setError('文件无法读取，请刷新。') }
  }
  function download(item: ProjectDocument) {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([item.text], {type:'text/plain;charset=utf-8'}))
    link.download = item.name
    try {link.click()} finally {setTimeout(()=>URL.revokeObjectURL(link.href),30000)}
  }
  const rows = entries.filter(item => !library || matchesLibrary(library.notes, `doc:${item.ref}`,
    library.query, library.favorite, `文件 文本 ${item.name}`, library.category))
  return <section aria-label="项目文件" className="ats-task-snippets ats-documents">
    {library?.canCombine && <div className="ats-folder-buttons">
      <button disabled={library.busy} onClick={() => library.combine('image', create)}>组合为图片提示词与参考图</button>
      <button disabled={library.busy} onClick={() => library.combine('video', create)}>组合为视频提示词与首帧</button>
    </div>}
    <h3>素材库文字资料 · {entries.length} / 40</h3>
    <input hidden ref={input} type="file" aria-label="导入项目文件" accept=".txt,.md,.csv,.json,.docx,.xlsx,.pptx,.pdf" onChange={e=>{
      const file = e.target.files?.[0]
      e.target.value = ''
      if (file) void refresh(file)
    }} />
    <div className="ats-folder-buttons">
      <button disabled={pending || entries.length >= 40} onClick={()=>input.current?.click()}>添加文档</button>
      <button disabled={pending} onClick={()=>void refresh()}>刷新文件</button>
    </div>
    <p>已打开的项目文件夹可直接提问，无需在这里导入。额外资料保留在本机，可加入草稿或允许智能体本轮查阅并发给模型。</p>
    <p>Word、Excel、PPTX、文本型 PDF（最多 8 MiB）只提取文字。也可添加 TXT、MD、CSV、JSON。每份文字最多 128 KiB。</p>
    {error && <small role="alert">{error}</small>}
    {!!entries.length && !rows.length && <small role="status">没有匹配的项目文件</small>}
    {rows.map(item=>{
      const id = `doc:${item.ref}`
      const alias = library?.notes.get(id)?.name
      return <div key={item.ref}>
      <button className="ats-doc-row" disabled={pending} aria-expanded={opened?.ref===item.ref} onClick={()=>void open(item.ref)}>
        <span className="truncate">{alias && `${alias} · `}{item.name}</span><small>{item.length} 字符</small>
      </button>
      <Organize kind="document" id={id} label={alias || item.name} read={async signal => {
        const doc = await bridge.projectDocuments(session,task,project,{kind:'read',ref:item.ref})
        if (signal.aborted || doc.ref !== item.ref || doc.name !== item.name || doc.created !== item.created || doc.text.length !== item.length) return null
        return { name: doc.name, blob: new Blob([doc.text], {type:'text/plain;charset=utf-8'}) }
      }} />
      {opened?.ref===item.ref && <>
        <pre>{opened.text}</pre>
        <div className="ats-folder-buttons">
          {removing ? <><span>删除项目中的副本？</span><button disabled={pending} onClick={()=>void refresh(undefined,item.ref)}>确认删除副本</button>
            <button onClick={()=>setRemoving(false)}>取消</button></> : <>
            <button onClick={()=>append(`【${opened.name}】\n${opened.text}`)}>加入对话草稿</button>
            <button onClick={()=>create('image',opened.text)}>作为图片提示词</button>
            <button onClick={()=>create('video',opened.text)}>作为视频提示词</button>
            <button onClick={()=>download(opened)}>下载文件</button>
            <button onClick={()=>setRemoving(true)}>删除副本</button>
          </>}
        </div>
      </>}
    </div>})}
  </section>
}
