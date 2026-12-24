import { useMemo, useState } from 'react'
import { filterAssets, type taskAssets } from './taskAssets'

const pageSize = 50

export function TaskSnippets({ entries, locate }: { entries: ReturnType<typeof taskAssets>; locate: (id: string) => void }) {
  const [language, filter] = useState('')
  const [id, select] = useState('')
  const [query, search] = useState('')
  const [page, setPage] = useState(0)
  function resetResults() { select(''); setPage(0) }
  const languages = [...new Set(entries.map(entry => entry.language))]
  const visible = useMemo(() => filterAssets(entries, language, query), [entries, language, query])
  const pages = Math.ceil(visible.length / pageSize)
  const items = visible.slice(page * pageSize, (page + 1) * pageSize)
  const current = items.find(entry => entry.id === id) ?? items[0]
  if (!entries.length) return null
  return <section className="ats-task-snippets" aria-label="任务代码片段">
    <h3>本任务代码 · {visible.length} 段</h3>
    <div className="ats-folder-buttons">
      <input type="search" aria-label="搜索任务代码" placeholder="搜索代码或轮次，如第 2 轮" value={query}
        onChange={event => { search(event.target.value); resetResults() }} />
      {(query || language) && <button onClick={() => { search(''); filter(''); resetResults() }}>清除筛选</button>}
    </div>
    <div className="ats-folder-buttons">
      {languages.length > 1 && <select aria-label="筛选代码语言" value={language}
        onChange={event => { filter(event.target.value); resetResults() }}>
        <option value="">全部语言</option>
        {languages.map(item => <option key={item}>{item}</option>)}
      </select>}
      {current && <>
        <select aria-label="选择任务片段" value={current.id} onChange={event => select(event.target.value)}>
          {items.map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
        </select>
        <button onClick={() => locate(current.id)}>定位原回复</button>
      </>}
    </div>
    {pages > 1 && <div className="ats-folder-buttons">
      <button disabled={!page} onClick={() => { setPage(page - 1); select('') }}>上一页</button>
      <span>{page + 1} / {pages}</span>
      <button disabled={page + 1 >= pages} onClick={() => { setPage(page + 1); select('') }}>下一页</button>
    </div>}
    {current ? <pre className="ats-code" key={current.id} tabIndex={0}>{current.content}</pre>
      : <p role="status">没有匹配的代码片段</p>}
  </section>
}
