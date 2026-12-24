import { useState } from 'react'
import type { taskAssets } from './taskAssets'

export function TaskSnippets({ entries, locate }: { entries: ReturnType<typeof taskAssets>; locate: (id: string) => void }) {
  const [language, filter] = useState('')
  const [id, select] = useState('')
  const languages = [...new Set(entries.map(entry => entry.language))]
  const visible = entries.filter(entry => !language || entry.language === language)
  const current = visible.find(entry => entry.id === id) ?? visible[0]
  if (!current) return null
  return <section className="ats-task-snippets" aria-label="任务代码片段">
    <h3>本任务代码 · {visible.length} 段</h3>
    <div className="ats-folder-buttons">
      {languages.length > 1 && <select aria-label="筛选代码语言" value={language}
        onChange={event => { filter(event.target.value); select('') }}>
        <option value="">全部语言</option>
        {languages.map(item => <option key={item}>{item}</option>)}
      </select>}
      <select aria-label="选择任务片段" value={current.id} onChange={event => select(event.target.value)}>
        {visible.map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
      </select>
      <button onClick={() => locate(current.id)}>定位原回复</button>
    </div>
    <pre className="ats-code" key={current.id} tabIndex={0}>{current.content}</pre>
  </section>
}
