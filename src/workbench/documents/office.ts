import { unzipSync } from 'fflate'

export class DocumentError extends Error {}
export function reject(reason = '文件损坏或格式与后缀不符'):never { throw new DocumentError(reason) }
const unsafe = '含有宏、外部引用或受保护内容，请另存为无活动内容的副本'
const large = '文档超限，请拆分后重试'
const all = (root:Document|Element, tag:string) => Array.from(root.getElementsByTagNameNS('*',tag))
const text = (root:Element) => all(root,'t').map(t=>t.textContent).join('')
const attrId = (el:Element) => el.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id') || ''

// Never extract to disk. Charge every directory entry, including ignored media.
export function readOffice(bytes:Uint8Array, kind:string) {
  if (bytes[0] !== 80 || bytes[1] !== 75) reject('不支持加密文件或旧版 Office 格式')
  let total = 0
  const names = new Set<string>()
  if (bytes.length < 22) reject()
  const files = unzipSync(bytes,{filter(entry) {
    const name = entry.name.toLowerCase()
    if (names.has(name) || /(^|\/)\.\.?\/|^\/|[\\:\0]/.test(name)) reject()
    names.add(name)
    total += entry.originalSize
    if (names.size > 512 || total > 24*1024*1024 || entry.originalSize > 8*1024*1024) reject(large)
    if (!entry.compression && entry.size !== entry.originalSize) reject()
    if (name.endsWith('/') && !entry.originalSize) return false
    // Office printers may contribute opaque, inert settings. Never inflate them.
    if (/^(ppt|xl|word)\/printersettings\/printersettings\d+\.bin$/.test(name)) return false
    if (/(vbaproject|activex|externallinks|embeddings|customui|\.bin$|\.exe$|\.js$)/.test(name)) reject(unsafe)
    return /\.(xml|rels)$/.test(name)
  }})
  const parts = new Map<string,Document>()
  for (const [name,raw] of Object.entries(files)) {
    const source = new TextDecoder('utf-8',{fatal:true}).decode(raw)
    if (/<!DOCTYPE|<!ENTITY|macroEnabled|vbaProject|<(\w+:)?(documentProtection|sheetProtection|oleObject|altChunk|instrText)\b/i.test(source)) reject(unsafe)
    const parsed = new DOMParser().parseFromString(source,'application/xml')
    if (all(parsed,'parsererror').length) reject()
    // Some writers always emit an empty workbookProtection element.
    if (all(parsed,'workbookProtection').some(el=>el.attributes.length>0 || el.children.length>0)) reject(unsafe)
    for (const link of all(parsed,'Relationship')) {
      const target = link.getAttribute('Target') || ''
      if (link.getAttribute('TargetMode')?.toLowerCase() === 'external' || /[:\\]|^\/\//.test(target)) reject(unsafe)
    }
    parts.set(name,parsed)
  }
  const part = (name:string) => parts.get(name) ?? reject()
  part('[Content_Types].xml')
  const root = all(part('_rels/.rels'),'Relationship').find(r=>r.getAttribute('Type')?.endsWith('/officeDocument'))
  const main = root?.getAttribute('Target')?.replace(/^\//,'')
  const lines:string[] = []
  let size = 0
  function push(line:string) {
    size += line.length + 1
    if (size > 131072 || lines.length >= 4096) reject(large)
    lines.push(line)
  }
  if (kind === 'docx' && main === 'word/document.xml') {
    const doc = part(main)
    for (const p of all(doc,'p')) {
      const value = all(p,'*').map(el => {
        if (el.localName === 't') return el.textContent
        if (el.localName === 'tab') return '\t'
        return ['br','cr'].includes(el.localName) ? '\n' : ''
      }).join('')
      push(value)
    }
  } else if ((kind === 'xlsx' && main === 'xl/workbook.xml') || (kind === 'pptx' && main === 'ppt/presentation.xml')) {
    const [dir,file] = main.split('/')
    const links = new Map(all(part(dir+'/_rels/'+file+'.rels'),'Relationship')
      .map(el=>[el.getAttribute('Id'),el.getAttribute('Target')]))
    const sheets = all(part(main),kind === 'xlsx' ? 'sheet' : 'sldId')
    if (!sheets.length || sheets.length > 100) reject(large)
    const strings = parts.has('xl/sharedStrings.xml') ? all(part('xl/sharedStrings.xml'),'si').map(text) : []
    sheets.forEach((sheet,index) => {
      const target = links.get(attrId(sheet)) ?? reject()
      const body = part(target.startsWith('/') ? target.slice(1) : dir+'/'+target)
      if (kind === 'pptx') {
        const blocks = all(body,'p').map(text).filter(Boolean)
        if (blocks.length) {
          push('第 '+(index+1)+' 页')
          blocks.forEach(push)
        }
        return
      }
      if (sheet.getAttribute('state') && sheet.getAttribute('state') !== 'visible') return
      if (all(body,'f').length) reject('含公式，请粘贴为数值后再导入')
      push('工作表 · '+sheet.getAttribute('name'))
      for (const row of all(body,'row')) {
        const cells:string[] = []
        let length = 0
        for (const cell of all(row,'c')) {
          const col = cell.getAttribute('r')?.match(/^[A-Z]+/)?.[0]
          const offset = col ? [...col].reduce((n,c)=>26*n+c.charCodeAt(0)-64,0)-1 : cells.length
          if (offset < cells.length || offset >= 512) reject(large)
          const t = cell.getAttribute('t')
          const raw = all(cell,'v')[0]?.textContent ?? ''
          const value = t === 's' ? strings[Number(raw)] ?? reject() : t === 'inlineStr' ? text(cell) : raw
          length += value.length
          if (length > 131072) reject(large)
          cells[offset] = value
        }
        push(cells.join('\t'))
      }
    })
  } else reject()
  if (!lines.some(line=>line.trim() && !line.startsWith('工作表 · '))) reject('没有可提取的正文')
  return lines.join('\n')
}
