// Limit the presentation timeline of non-fragmented MP4s with a single normal
// edit per track. The original, samples, offsets and decoding times stay intact.
export function filmTimeline(input, seconds) {
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength)
  function boxes(start, end) {
    const result = []
    for (let i = start; i < end;) {
      if (i + 8 > end || result.length >= 256) throw Error('MP4_BOX')
      const size = view.getUint32(i)
      if (size < 8 || i + size > end) throw Error('MP4_SIZE')
      result.push({ type: String.fromCharCode(...input.subarray(i + 4, i + 8)), start: i + 8, end: i + size })
      i += size
    }
    return result
  }
  function one(list, type, length = 0) {
    const matches = list.filter((b) => b.type === type)
    if (matches.length !== 1 || matches[0].end - matches[0].start < length) throw Error('MP4_STRUCTURE')
    return matches[0]
  }
  try {
    const top = boxes(0, input.length)
    if (top.some((b) => b.type === 'moof')) return input
    const movie = one(top, 'moov')
    const children = boxes(movie.start, movie.end)
    const head = one(children, 'mvhd', 20).start
    const scale = view.getUint32(head + 12)
    const duration = view.getUint32(head + 16)
    const target = seconds * scale
    if (
      !Number.isInteger(seconds) ||
      seconds < 1 ||
      seconds > 30 ||
      input[head] ||
      !scale ||
      duration <= target ||
      duration - target > scale * 0.5
    )
      return input
    const copy = new Uint8Array(input)
    const output = new DataView(copy.buffer)
    const read = (offset) => view.getUint32(offset)
    const put = (offset, value) => output.setUint32(offset, value)
    function childrenOf(list, type) {
      const node = one(list, type)
      return boxes(node.start, node.end)
    }
    const offsets = [head + 16]
    const tracks = children.filter((b) => b.type === 'trak')
    if (!tracks.length || tracks.length > 2 || children.some((b) => b.type === 'mvex')) return input
    for (const track of tracks) {
      const entries = boxes(track.start, track.end)
      const header = one(entries, 'tkhd', 24).start
      const edit = one(entries, 'edts')
      const list = one(boxes(edit.start, edit.end), 'elst', 20).start
      const length = view.getUint32(header + 20)
      if (
        input[header] ||
        input[list] ||
        length < target ||
        length > duration ||
        view.getUint32(list + 4) !== 1 ||
        view.getUint32(list + 8) !== length ||
        view.getInt32(list + 12) < 0 ||
        view.getUint32(list + 16) !== 65536
      )
        return input
      // Chromium can extend a movie past the edit list when queued samples
      // outlast the declared end. Keep a prefix of whole chunks, with all
      // sample tables describing that same prefix. Never move media bytes.
      const media = childrenOf(entries, 'mdia')
      const mdhd = one(media, 'mdhd', 20).start
      const rate = read(mdhd + 12)
      const start = read(list + 12)
      if (input[mdhd] || !rate) return input
      const tables = childrenOf(childrenOf(media, 'minf'), 'stbl')
      if (
        tables.some(
          (b) => !['stsd', 'stts', 'stss', 'ctts', 'stsc', 'stsz', 'stco', 'sgpd', 'sbgp'].includes(b.type),
        )
      )
        return input
      function table(type, stride, base = 4) {
        const b = one(tables, type, base + 4)
        const pos = b.start + base,
          n = read(pos)
        if (input[b.start] || n > 10000 || n < 1 || pos + 4 + n * stride !== b.end) throw Error('MP4_TABLE')
        return { n, pos, at: (i, field = 0) => read(pos + 4 + i * stride + field * 4) }
      }
      const sizes = table('stsz', 4, 8),
        times = table('stts', 8),
        map = table('stsc', 12),
        chunks = table('stco', 4)
      if (read(sizes.pos - 4) !== 0 || map.at(0) !== 1 || !times.at(0, 1)) return input
      const delta = times.at(0, 1)
      const composition = tables.some((b) => b.type === 'ctts') ? table('ctts', 8) : null
      if (composition && (composition.n !== sizes.n || composition.n > times.at(0))) return input
      let sample = 0,
        chunk = 0,
        run = 0,
        last = 0
      for (let i = 0; i < chunks.n; i++) {
        if (run + 1 < map.n && map.at(run + 1) === i + 1) run++
        const count = map.at(run, 1)
        if (!count || sample + count > sizes.n) return input
        let end = last
        for (let j = sample; j < sample + count; j++) {
          if (composition && composition.at(j) !== 1) return input
          end = Math.max(end, (j + 1) * delta + (composition?.at(j, 1) ?? 0) - start)
        }
        if (end > seconds * rate) break
        sample += count
        chunk = i + 1
        last = end
      }
      if (!sample || sample > times.at(0) || Math.abs(last / rate - seconds) >= 0.095) return input
      put(mdhd + 16, sample * delta)
      put(sizes.pos, sample)
      put(times.pos, 1)
      put(times.pos + 4, sample)
      put(chunks.pos, chunk)
      put(map.pos, run + Number(map.at(run) <= chunk))
      if (composition) put(composition.pos, sample)
      if (tables.some((b) => b.type === 'stss')) {
        const sync = table('stss', 4)
        let n = sync.n
        while (n && sync.at(n - 1) > sample) n--
        if (!n) return input
        put(sync.pos, n)
      }
      if (tables.some((b) => b.type === 'sbgp')) {
        const groups = table('sbgp', 8, 8)
        if (groups.n !== 1 || groups.at(0) !== sizes.n) return input
        put(groups.pos + 4, sample)
      }
      offsets.push(header + 20, list + 8)
    }
    for (const offset of offsets) output.setUint32(offset, target)
    return copy
  } catch {
    return input
  }
}

// Only compile the reviewed static subset. Never inject model markup into a document.
export function compileSite(code, sources, preview = false) {
  const tags = []
  let title = ''
  const body = code
    .trim()
    .split(/>\s*(?=<)/)
    .map((part, i, all) => {
      const line = part + (i === all.length - 1 ? '' : '>')
      const block = line.match(/^<(header|h1|h2|p)>([^<>]{1,180})<\/\1>$/u)
      if (block && block[2].trim()) {
        tags.push(block[1])
        const text = block[2].replace(/&/g, '&amp;')
        if (block[1] === 'header') title = text
        return '<' + block[1] + '>' + text + '</' + block[1] + '>'
      }
      if (['<main>', '</main>', '<section>', '</section>'].includes(line)) {
        tags.push(line.slice(1, -1))
        return line
      }
      const index = ['<hero/>', '<product/>', '<film/>'].indexOf(line)
      if (index < 0) throw Error('请按示例检查标签、文字长度及属性')
      tags.push(String(index))
      const src = sources[index]
      if (!/^(?:blob:[^"<>\s]+|(?:hero|product|film)\.[a-z0-9]+)$/.test(src)) throw Error('素材路径无效')
      return index === 2
        ? '<video controls muted playsinline preload="auto" src="' + src + '"></video>'
        : '<img alt="' + (index ? '产品图' : '主视觉') + '" src="' + src + '">'
    })
    .join('\n')
  const product = 'section 1 h2 p /section',
    film = 'h2 2'
  if (
    ![product + ' ' + film, film + ' ' + product].some(
      (parts) => tags.join(' ') === 'header main 0 h1 p ' + parts + ' /main',
    )
  )
    throw Error('请保留标题、主视觉、产品和影片区块')
  const source = preview ? 'blob:' : "'self'"
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src ${source}; media-src ${source}; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><style>
body{background:#faf8ef;color:#193e32;margin:0 auto;width:90%;max-width:1200px;font:18px/1.8 Georgia,"Songti SC",serif;overflow-wrap:anywhere}
header{padding:24px 0;font-size:22px;letter-spacing:.16em;border-bottom:1px solid #bac6af;margin-bottom:22px}
img,video{display:block;width:100%;max-height:68vh;object-fit:contain;background:#142b22}
main>img{object-fit:cover;aspect-ratio:2.25}h1,h2{font-weight:500;line-height:1.25;margin:36px 0 12px}h1{font-size:clamp(38px,6vw,84px)}h2{font-size:clamp(26px,4vw,46px)}
p{max-width:38em;margin:0 0 36px}section{padding:5%;background:#e7ecde;display:flow-root;margin:48px 0}
section img{float:left;width:48%;margin-right:6%}video{margin:24px 0 64px}
@media(max-width:640px){section img{float:none;width:100%}main>img{aspect-ratio:1.25}body{font-size:16px}}
</style></head><body>${body}</body></html>`
}
