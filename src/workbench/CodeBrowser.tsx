import { useEffect, useRef, useState } from 'react'
import type { CodeFile, CodeList, CodeSearch } from './runtime/contracts'
import { Icon } from './Icon'
import { displayedText } from './CodeApproval'
import { LocalEditor, type ManualCode } from './LocalCode'

type Props = { session: string; task: string; selection: string; revision?: string; manual?: ManualCode; blocked?: boolean }
type Match = CodeSearch['matches'][number]
type Page = CodeFile & { offsets: number[]; match?: Match }

function PageText({ page }: { page: Page }) {
  const { match, offsets, text } = page
  if (!match || offsets.length !== match.offsets.length) return displayedText(text) || '（空文件）'
  const start = match.position - offsets.at(-1)!
  return <>{displayedText(text.slice(0, start))}<mark>{displayedText(text.slice(start, start + match.length))}</mark>
    {displayedText(text.slice(start + match.length))}</>
}

export function CodeBrowser({ session, task, selection, revision, manual, blocked }: Props) {
  const [directory, setDirectory] = useState<CodeList & { folder: string; offset: number }>()
  const [page, setPage] = useState<Page>()
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState<CodeSearch & { query: string }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [editor, setEditor] = useState<{ file?: CodeFile }>()
  const [savedPath, setSavedPath] = useState('')
  const [outdated, setOutdated] = useState<string>()
  const ticket = useRef(0)
  const preview = useRef<HTMLElement>(null)
  const bridge = window.workbench!
  const request = async (read: () => Promise<() => void>) => {
    const turn = ++ticket.current
    setBusy(true)
    setError('')
    setSavedPath('')
    try {
      const publish = await read()
      if (ticket.current === turn) publish()
    } catch (reason) {
      if (ticket.current !== turn) return
      setPage(undefined)
      setError(String(reason).endsWith('PROJECT_UNAVAILABLE') ? '目录已失效，请重新选择。' :
        String(reason).endsWith('CODE_WRITE_CONFLICT') ? '文件已变化，请重新打开或再次查找。' :
          '无法读取。请选择不含敏感信息、大小不超过 512 KiB 的 UTF-8 文件。')
    } finally { if (ticket.current === turn) setBusy(false) }
  }
  const list = (folder = '', offset = 0) => request(async () => {
    const data = await bridge.codeView(session, task, { selection, kind: 'list', folder, offset })
    return () => { setDirectory({ ...data, folder, offset }); setPage(undefined); setSearch(undefined) }
  })
  const readFile = (path: string, offsets = [0], version?: string, match?: Match) => request(async () => {
    const offset = offsets.at(-1)!
    const data = await bridge.codeView(session, task, { selection, kind: 'read', path, offset })
    if (version && version !== data.version) throw Error('CODE_WRITE_CONFLICT')
    const next = match?.offsets[offsets.length] ?? data.next
    const text = next === null ? data.text : data.text.slice(0, next - offset)
    return () => setPage({ ...data, offsets, match, next, text })
  })
  const find = () => request(async () => {
    const data = await bridge.codeView(session, task, { selection, kind: 'search', query: query.trim() })
    return () => { setPage(undefined); setSearch({ ...data, query: query.trim() }) }
  })
  useEffect(() => {
    void list()
    return () => { ticket.current++ }
  }, [session, task, selection])
  useEffect(() => {
    if (!page) return
    const box = preview.current
    if (box) {
      box.querySelector('pre')?.scrollTo(0, 0)
      box.scrollIntoView({ block: 'nearest' })
      box.querySelector('mark')?.scrollIntoView({ block: 'center', inline: 'nearest' })
    }
  }, [page])
  // An operation on another file must not invalidate an unchanged preview.
  useEffect(() => {
    if (!page || revision === undefined) return
    let active = true
    const changed = () => {
      if (active) { setOutdated(page.version); setSavedPath('') }
    }
    void bridge.codeView(session, task, { selection, kind: 'read', path: page.path, offset: 0 })
      .then(data => { if (data.version !== page.version) changed() }, changed)
    return () => { active = false }
  }, [revision, page?.version, session, task, selection])
  const singlePage = page && page.next === null && page.offsets.length === 1
  const editable = singlePage && new Set(page.text.match(/\r\n|\r|\n/g)).size <= 1
  const stale = !!page && outdated === page.version
  async function saved(path: string) {
    setEditor(undefined)
    if (!editor?.file) await list()
    await readFile(path)
    setSavedPath(path)
  }
  return <section className="ats-code-browser" aria-label="项目文件">
    {manual && editor && <LocalEditor file={editor.file} run={manual.run} saved={saved} close={() => setEditor(undefined)} />}
    <form onSubmit={event => { event.preventDefault(); if (!busy && query.trim()) void find() }}>
      <input type="search" aria-label="搜索项目内容" maxLength={80} placeholder="搜索项目内容" value={query}
        onChange={event => setQuery(event.target.value)} />
      <button disabled={busy || !query.trim()}>查找</button>
      {manual && <button type="button" disabled={busy || blocked} onClick={() => setEditor({})}>
        <Icon name="plus" />新建文件</button>}
    </form>
    {error && <p role="alert">{error}</p>}
    {savedPath && <p role="status">已写入 <bdi>{savedPath}</bdi>，可在「审阅变更」中撤销。</p>}
    {busy && <p role="status">正在读取本机项目…</p>}
    {page && <section ref={preview} aria-label="文件内容">
      <div className="ats-code-row"><Icon name="file" /><bdi>{page.path}</bdi>
        {manual && editable && <button disabled={busy || blocked || stale} onClick={() => setEditor({ file: page })}>编辑文件</button>}
        <button aria-label="重新打开文件" disabled={busy} onClick={() => void readFile(page.path)}><Icon name="refresh" /></button>
        <button aria-label="关闭文件" onClick={() => { ticket.current++; setBusy(false); setPage(undefined) }}><Icon name="close" /></button>
      </div>
      {manual && !editable && <p>手动编辑仅支持单页、换行一致的文件。当前可只读查看。</p>}
      {stale &&
        <p role="status" className="ats-code-warn">项目有变更。当前显示上次读取的内容，请重新打开文件核对。</p>}
      <pre dir="ltr" tabIndex={0}><PageText page={page} /></pre>
      <div className="ats-code-row">
        <small>UTF-8 · 第 {page.offsets.length} 页{page.match?.offsets.length === page.offsets.length &&
          ` · 命中第 ${page.match.line} 行`}{page.next !== null && ' · 还有后文'}</small>
        {page.offsets.length > 1 && <button disabled={busy} onClick={() =>
          void readFile(page.path, page.offsets.slice(0, -1), page.version, page.match)}>上一页</button>}
        {page.next !== null && <button disabled={busy} onClick={() =>
          void readFile(page.path, [...page.offsets, page.next!], page.version, page.match)}>下一页</button>}
      </div>
    </section>}
    {search ? <>
      <div className="ats-code-row"><bdi>“{search.query}” · {search.matches.length} 处匹配</bdi>
        <button disabled={busy} onClick={() => { setSearch(undefined); setPage(undefined) }}>返回文件</button></div>
      {search.matches.map(hit =>
        <button className="ats-source-match" key={hit.path + ':' + hit.line} aria-label={`打开 ${hit.path} 第 ${hit.line} 行`}
          disabled={busy} onClick={() => void readFile(hit.path, hit.offsets, hit.version, hit)}>
          <bdi>{hit.path} · 第 {hit.line} 行</bdi><code>{displayedText(hit.excerpt)}</code>
        </button>)}
      {(search.truncated || search.skipped > 0) && <p>跳过 {search.skipped} 个不可读文件。
        {search.truncated && '已达到扫描或 20 条结果上限。'}</p>}
    </> : directory && <>
      <div className="ats-code-row">
        {directory.folder && <button disabled={busy} onClick={() => void list(directory.folder.split('/').slice(0, -1).join('/'))}>
          <Icon name="left" />上级</button>}
        <bdi>{directory.folder || '根目录'} · 含子目录</bdi>
        <button aria-label="刷新文件列表" disabled={busy} onClick={() => void list(directory.folder)}><Icon name="refresh" /></button>
      </div>
      <div className="ats-source-list">
        {!directory.entries.length && <p>此目录没有可显示的条目。</p>}
        {directory.entries.map(({ path, kind }) => <button key={path} aria-label={`打开 ${path}`}
          aria-pressed={page?.path === path} disabled={busy} onClick={() => void (kind === 'folder' ? list(path) : readFile(path))}>
          <Icon name={kind} /><bdi>{path}</bdi>{kind === 'folder' && <Icon name="right" />}
        </button>)}
      </div>
      <div className="ats-code-row">
        <small>{directory.entries.length ? `${directory.offset + 1}–${directory.offset + directory.entries.length} 项` : '0 项'}
          {directory.truncated && ' · 扫描未覆盖全部文件'}</small>
        {directory.offset > 0 && <button disabled={busy}
          onClick={() => void list(directory.folder, Math.max(0, directory.offset - 60))}>前 60 项</button>}
        {directory.next !== null && <button disabled={busy}
          onClick={() => void list(directory.folder, directory.next!)}>后 60 项</button>}
      </div>
    </>}
    <p>本机浏览不向模型发送内容。隐藏文件、链接、依赖目录和部分敏感文件已过滤。</p>
  </section>
}
