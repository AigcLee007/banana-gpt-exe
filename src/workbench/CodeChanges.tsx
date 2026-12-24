import { useMemo, useState } from 'react'
import { lineDiff } from './lineDiff'
import { comparisonOptions, snippetLabel, type CodeBlock } from './codeBlocks'

export function CodeChanges({ previous, latest }: { previous: CodeBlock[]; latest: CodeBlock[] }) {
  const options = useMemo(() => comparisonOptions(previous, latest), [previous, latest])
  const [selected, select] = useState(0)
  const [baseline, choose] = useState<number>()
  const option = options[selected] ?? options[0]
  if (!option) return <section className="ats-folder-panel"><p>最近两次完成的回复没有同语言代码可对比。</p></section>
  const prior = baseline !== undefined && option.matches.includes(baseline) ? baseline : option.preferred
  const current = latest[option.current]
  return <section className="ats-folder-panel ats-code-changes" aria-label="回复代码对比">
    {(previous.length > 1 || latest.length > 1) && <div className="ats-folder-buttons">
      <label>上次 <select value={prior} onChange={event => choose(Number(event.target.value))}>
        {option.matches.map(i => <option key={i} value={i}>{snippetLabel(previous[i], i)}</option>)}
      </select></label>
      <label>本次 <select value={selected} onChange={event => { select(Number(event.target.value)); choose(undefined) }}>
        {options.map(({ current }, i) => <option key={i} value={i}>{snippetLabel(latest[current], current)}</option>)}
      </select></label>
    </div>}
    <Comparison key={`${prior}:${option.current}`} before={previous[prior].content} after={current.content} language={current.language} />
  </section>
}

function Comparison({ before, after, language }: { before: string; after: string; language: string }) {
  const rows = useMemo(() => lineDiff(before, after), [before, after])
  const added = rows?.filter(row => !row.before).length
  const removed = rows?.filter(row => !row.after).length
  return <>
    <div className="ats-folder-heading">
      <h2>回复代码对比{language && ` · ${language}`}</h2>
      {rows && <strong>+{added} −{removed}</strong>}
    </div>
    <p>对比本任务最近两次完成回复的同语言代码。未读取或修改本地文件。</p>
    {!rows ? <p>代码过长，每段最多支持 400 行、65,536 个字符。</p>
      : !added && !removed ? <p>两段代码相同</p>
      : <pre tabIndex={0} aria-label="上次行号、本次行号和代码">{rows.map(({ before, after, text }, index) =>
        <span key={index} data-edit={!before ? 'add' : !after ? 'remove' : undefined}>
          <small>{before}</small><small>{after}</small>{!before ? '+ ' : !after ? '− ' : '  '}{text}
        </span>)}</pre>}
  </>
}
