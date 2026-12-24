import { useMemo } from 'react'
import { lineDiff } from './lineDiff'

export function CodeChanges({ before, after, language }: { before: string; after: string; language: string }) {
  const rows = useMemo(() => lineDiff(before, after), [before, after])
  const added = rows?.filter(row => !row.before).length
  const removed = rows?.filter(row => !row.after).length
  return <section className="ats-folder-panel ats-code-changes" aria-label="回复代码对比">
    <div className="ats-folder-heading">
      <h2>回复代码对比{language && ` · ${language}`}</h2>
      {rows && <strong>+{added} −{removed}</strong>}
    </div>
    <p>对比本任务最近两次完成回复的首段代码。未读取或修改本地文件。</p>
    {!rows ? <p>代码过长，每段最多支持 400 行、65,536 个字符。</p>
      : !added && !removed ? <p>两段代码相同</p>
      : <pre tabIndex={0} aria-label="上次行号、本次行号和代码">{rows.map(({ before, after, text }, index) =>
        <span key={index} data-edit={!before ? 'add' : !after ? 'remove' : undefined}>
          <small>{before}</small><small>{after}</small>{!before ? '+ ' : !after ? '− ' : '  '}{text}
        </span>)}</pre>}
  </section>
}
