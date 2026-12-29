import { useEffect, useRef, useState } from 'react'
import type { DocumentEntry, SkillDocument, SkillGrant, TextCount, LocalTool } from './runtime/contracts'
import { compile } from './documents/compile'
import './skillCenter.css'

type Props = {
  session:string; project:string; task:string; name:string
  close:()=>void; library:()=>void
}
export function SkillCenter({session,project,task,name,close,library}:Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [entries,setEntries] = useState<DocumentEntry[]>([])
  const [refs,setRefs] = useState<string[]>([])
  const [grant,setGrant] = useState<SkillGrant|null>(null)
  const [preview,setPreview] = useState<SkillDocument[]>([])
  const [tool,setTool] = useState<LocalTool>()
  const [counts,setCounts] = useState<TextCount[]>([])
  const [cover,setCover] = useState<File>()
  const [busy,setBusy] = useState(true)
  const [error,setError] = useState('')
  const bridge = window.workbench!
  const scope = [session, task, project] as const
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    let live = true
    Promise.all([
      bridge.projectDocuments(session,task,project,{kind:'list'}),
      bridge.projectSkill(session,task,project,{kind:'status'}),
    ]).then(([rows,current]) => {
      if (!live) return
      setEntries(rows)
      setGrant(current)
      setRefs(current?.refs ?? [])
    }).catch(() => { if (live) setError('资料读取失败，请重新打开技能中心。') })
      .finally(() => { if (live) setBusy(false) })
    return () => { live = false; element.close() }
  },[bridge,session,task,project])

  useEffect(() => {
    if (!tool || !grant) return
    return () => {
      void bridge.projectSkill(session,task,project,{kind:'mcpClose',token:grant.token,id:tool.id}).catch(()=>{})
    }
  },[bridge,session,task,project,grant,tool])

  async function localTool() {
    if (!grant) return
    setBusy(true)
    setError('')
    const token = grant.token
    try {
      if (tool) {
        setCounts(await bridge.projectSkill(...scope,{kind:'mcpRun',id:tool.id,token}))
      } else {
        const connected = await bridge.projectSkill(...scope,{kind:'mcpConnect',token})
        if (!dialog.current?.open) {
          await bridge.projectSkill(...scope,{kind:'mcpClose',token,id:connected.id})
        } else setTool(connected)
      }
    } catch {
      setError('本地工具不可用或已断开，请检查授权后重新连接。')
      setTool(undefined)
      setCounts([])
    } finally { setBusy(false) }
  }

  async function change() {
    setBusy(true)
    setError('')
    setPreview([])
    setCover(undefined)
    setTool(undefined)
    setCounts([])
    try {
      if (grant) {
        await bridge.projectSkill(...scope,{kind:'revoke',token:grant.token})
        setGrant(null)
        setRefs([])
      } else {
        setGrant(await bridge.projectSkill(...scope,{kind:'grant',refs}))
      }
    } catch {
      setError('授权状态未确认，请重新打开技能中心并检查资料大小。')
    } finally { setBusy(false) }
  }
  async function run(format?:'docx'|'xlsx'|'pptx'|'pdf') {
    if (!grant) return
    setBusy(true)
    setError('')
    try {
      // Recheck the live grant on every download, even after a successful preview.
      let bytes:Uint8Array
      try {
        if (format === 'pptx' || format === 'pdf') {
          const png = format === 'pptx' && cover ? new Uint8Array(await cover.arrayBuffer()) : undefined
          if (!dialog.current?.open) return
          const result = await bridge.officeDocument(...scope,{kind:'export',token:grant.token,format,cover:png})
          if (!result.bytes) { setError(result.error || '导出失败'); return }
          bytes = result.bytes
        } else {
          const docs = await bridge.projectSkill(...scope,{kind:'run',token:grant.token})
          if (!dialog.current?.open) return
          if (!format) return setPreview(docs)
          bytes = compile(docs, format)
        }
        if (!dialog.current?.open) return
        const link = document.createElement('a')
        link.download = '项目资料汇编-' + Date.now() + '.' + format
        link.href = URL.createObjectURL(new Blob([new Uint8Array(bytes)]))
        try { link.click() } finally { setTimeout(() => URL.revokeObjectURL(link.href),30000) }
      } catch (e) {
        if (!(e instanceof Error) || e.message.includes('Error invoking')) throw e
        setError(e.message)
      }
    } catch {
      setPreview([])
      setError('授权已失效或资料不可用，请重新打开技能中心。')
    } finally { setBusy(false) }
  }

  return <dialog ref={dialog} className="ats-skills" aria-labelledby="skill-title" onCancel={close}>
    <header><strong id="skill-title">技能中心</strong><button onClick={close} aria-label="关闭技能中心">关闭</button></header>
    <section>
      <div className="ats-skill-meta"><span>内置 · 本地运行</span><b>{grant ? '已启用' : '未启用'}</b></div>
      <h2>项目资料汇编</h2>
      <p>将「{name}」的文字资料按勾选顺序汇编成 Word、PPTX、PDF，或按来源、行号、正文导出 Excel。</p>
      <p>仅读取勾选的副本，不联网、不调用模型。切换任务或重启后需重新授权。</p>
      <div className="ats-skill-meta"><strong>文字资料 · {refs.length} / 8</strong>
        {!grant && <button onClick={library}>去素材库添加</button>}</div>
      {!entries.length && !busy && !error && <p>还没有文字资料。请先在素材库添加文档。</p>}
      <div className="ats-skill-files">{entries.map(item =>
        <label key={item.ref}><input type="checkbox" checked={refs.includes(item.ref)}
          disabled={busy || !!grant || (refs.length >= 8 && !refs.includes(item.ref))}
          onChange={e => setRefs(e.target.checked ? [...refs,item.ref] : refs.filter(ref => ref !== item.ref))}/>
          <span>{item.name}</span><small>{item.length} 字符</small></label>)}</div>
      <small>合计最多 128 KiB，导出最多 4096 行。撤权会清空预览，已下载的文件保留。</small>
      {preview.length > 0 && <article aria-label="汇编预览">{preview.map((doc,i) =>
        <div key={i}><strong>{i+1}. {doc.name}</strong><pre>{doc.text}</pre></div>)}</article>}
      {!!preview.length && <label>幻灯片首页配图（可选）
        <input type="file" accept="image/png" disabled={busy} onChange={event=>{
          const file = event.target.files?.[0]
          if (file && file.size > 2097152) {
            event.target.value = ''
            setCover(undefined)
            setError('请使用 2 MiB 以内的 PNG 图片')
          } else { setCover(file); setError('') }
        }}/></label>}
      {grant && <div className="ats-local-tool">
        <strong>本地 MCP · 文字统计</strong>
        <p>仅在点击统计时将所选正文交给随应用提供的本地进程。关闭面板或撤权后断开。</p>
        <button disabled={busy} onClick={localTool}>{tool ? '统计所选文字' : '连接本地 MCP'}</button>
        {tool && <button onClick={()=>{ setTool(undefined); setCounts([]) }}>断开 MCP</button>}
        {counts.map((item,i)=><div key={i}>{entries.find(e=>e.ref===grant.refs[i])?.name} · {item.lines} 行 · {item.characters} 字符</div>)}
      </div>}
      {error && <p role="alert">{error}</p>}
    </section>
    <footer>
      <button disabled={busy || !refs.length} className={grant ? 'revoke' : 'primary'} onClick={change}>
        {grant ? '撤销授权' : '授权所选资料并启用'}</button>
      {grant && <button className="primary" disabled={busy} onClick={()=>run()}>生成预览</button>}
      {!!preview.length && <>
        <button disabled={busy} onClick={()=>run('docx')}>下载 Word</button>
        <button disabled={busy} onClick={()=>run('xlsx')}>下载 Excel</button>
        <button disabled={busy} onClick={()=>run('pptx')}>下载 PPTX</button>
        <button disabled={busy} onClick={()=>run('pdf')}>下载 PDF</button>
      </>}
    </footer>
  </dialog>
}
