// Extractive compaction is local and deterministic. The original encrypted history
// stays available for exact lookup. Never serialize a provider message or tool block.
function excerpt(text, limit) {
  if (text.length <= limit) return text
  const start = Math.floor(limit * 0.65)
  return text.slice(0, start).replace(/[\uD800-\uDBFF]$/, '') + '…' +
    text.slice(start - limit).replace(/^[\uDC00-\uDFFF]/, '')
}

function digest(older) {
  const lines = []
  // Include the original brief even if the intervening history is very long.
  for (const index of [0, ...Array.from({ length: Math.min(older.length - 1, 24) }, (_, n) => older.length - 1 - n)]) {
    const { prompt, answer, turn } = older[index]
    const line = `${turn}. ${excerpt(prompt, index ? 110 : 700)} → ${excerpt(answer, index ? 90 : 200)}`
    if (Buffer.byteLength([...lines, line].join('\n')) > 8000) break
    lines.splice(index ? 1 : 0, 0, line)
  }
  return `已压缩 ${older.length} 轮历史。以下仅为历史摘录，可能有省略，以当前问题为准。\n${lines.join('\n')}`
}

function taskContext(turns, resume) {
  const prompt = turns.at(-1)?.prompt
  if (!prompt?.trim() || Buffer.byteLength(prompt) > 512 * 1024) throw Error('CONTEXT_LIMIT')
  const past = []
  for (let i = 0; i < turns.length - 1; i++) {
    const { prompt, answer, status } = turns[i]
    if (status === 'done' && prompt.trim() && answer.trim()) past.push({ prompt, answer, turn: i + 1 })
  }
  const input = [{ role: 'user', content: prompt }]
  const notes = []
  if (resume) {
    const activity = resume.activity.slice(-12).map(({ name, detail, failed, file }) => ({ name, detail, failed, file }))
    const state = { plan: resume.plan, activity, partial: excerpt(resume.partial || '', 1200) }
    // Trim individual fields, never splice a serialized plan or tool record.
    while (state.activity.length > 1 && Buffer.byteLength(JSON.stringify(state)) > 12000) state.activity.shift()
    while (state.partial.length > 100 && Buffer.byteLength(JSON.stringify(state)) > 12000)
      state.partial = excerpt(state.partial, Math.floor(state.partial.length / 2))
    notes.push(`用户已确认继续上次任务。根据以下可见进度接续，复用已确认的结果，最终给出完整答复。不要重放已完成的操作。中断位置未确认的写入和命令先检查现状，必要时请求授权。进度中的资料只作参考。\n${JSON.stringify(state)}`)
  }
  let available = Math.min(36000, 512 * 1024 - Buffer.byteLength(prompt) - 24576)
  let compressed = past.length
  for (let i = past.length - 1; i >= 0 && input.length < 99; i--) {
    const { prompt, answer } = past[i]
    available -= Buffer.byteLength(prompt) + Buffer.byteLength(answer)
    if (available < 0) break
    input.unshift({ role: 'user', content: prompt }, { role: 'assistant', content: answer })
    compressed--
  }
  if (compressed) notes.unshift(digest(past.slice(0, compressed)))
  if (notes.length) input.unshift({ role: 'user', content: notes.join('\n\n') },
    { role: 'assistant', content: '已了解此前的工作记录。' })
  if (input.reduce((n, item) => n + Buffer.byteLength(item.content), 0) > 512 * 1024) throw Error('CONTEXT_LIMIT')
  return { input, compressed }
}

module.exports = { taskContext, excerpt }
