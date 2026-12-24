type Row = { before?: number; after?: number; text: string }

export function lineDiff(before: string, after: string): Row[] | null {
  if (before.length > 65536 || after.length > 65536) return null
  const a = before ? before.split(/\r?\n/, 401) : []
  const b = after ? after.split(/\r?\n/, 401) : []
  if (a.length > 400 || b.length > 400) return null

  // Longest common subsequence of the two suffixes at each pair of lines.
  const lengths = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lengths[i][j] = a[i] === b[j] ? 1 + lengths[i + 1][j + 1]
        : Math.max(lengths[i + 1][j], lengths[i][j + 1])
    }
  }
  const rows: Row[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (a[i] === b[j]) {
      rows.push({ before: i + 1, after: j + 1, text: a[i] })
      i++
      j++
    } else if (j === b.length || (i < a.length && lengths[i + 1][j] >= lengths[i][j + 1])) {
      rows.push({ before: i + 1, text: a[i++] })
    } else {
      rows.push({ after: j + 1, text: b[j++] })
    }
  }
  return rows
}
