export type CodeBlock = { language: string; content: string; start: number; end: number }

export function codeBlocks(reply = '') {
  const blocks: CodeBlock[] = []
  let opening: { language: string; start: number; body: number } | undefined
  for (const match of reply.matchAll(/^```([\w.+#-]*)[ \t]*(?=\r?$)/gm)) {
    const end = match.index + match[0].length
    if (!opening) {
      opening = { language: match[1], start: match.index, body: end + (reply[end] === '\r' ? 2 : 1) }
      continue
    }
    if (match[1]) continue
    blocks.push({
      language: opening.language, content: reply.slice(opening.body, match.index).replace(/\r?\n$/, ''),
      start: opening.start, end,
    })
    opening = undefined
    if (blocks.length === 64) break
  }
  return blocks
}

export function comparisonOptions(previous: CodeBlock[], latest: CodeBlock[]) {
  const groups = new Map<string, number[]>()
  const seen = new Map<string, number>()
  previous.forEach(({ language }, index) => {
    const key = language.toLowerCase()
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(index)
  })
  return latest.flatMap(({ language }, current) => {
    const key = language.toLowerCase()
    const matches = groups.get(key)
    if (!matches) return []
    const ordinal = seen.get(key) ?? 0
    seen.set(key, ordinal + 1)
    return [{ current, matches, preferred: matches[ordinal] ?? matches[0] }]
  })
}

export function snippetLabel(block: CodeBlock, index: number) {
  return `${block.language || '纯文本'} · 片段 ${index + 1}`
}
