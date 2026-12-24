import { codeBlocks, snippetLabel, type CodeBlock } from './codeBlocks'
import type { TextTurn } from './runtime/contracts'

const cache = new WeakMap<TextTurn, { answer: string; blocks: CodeBlock[] }>()

export function completedBlocks(turn?: TextTurn) {
  if (turn?.status !== 'done') return []
  const saved = cache.get(turn)
  if (saved?.answer === turn.answer) return saved.blocks
  const blocks = codeBlocks(turn.answer)
  cache.set(turn, { answer: turn.answer, blocks })
  return blocks
}

export function taskAssets(turns: TextTurn[]) {
  const entries: { id: string; label: string; language: string; content: string }[] = []
  for (let i = turns.length - 1; i >= 0; i--) {
    completedBlocks(turns[i]).forEach((block, index) => entries.push({
      id: `${i + 1}-${index + 1}`,
      label: `第 ${i + 1} 轮 · ${snippetLabel(block, index)}`,
      language: block.language.toLowerCase() || '纯文本',
      content: block.content,
    }))
  }
  return entries
}

export function filterAssets(entries: ReturnType<typeof taskAssets>, language: string, query: string) {
  const text = query.trim().toLowerCase()
  return entries.filter(entry => (!language || entry.language === language) &&
    (!text || entry.label.toLowerCase().includes(text) || entry.content.toLowerCase().includes(text)))
}
