import { strToU8, zipSync } from 'fflate'
import type { SkillDocument } from '../runtime/contracts'

const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const schemas = 'http://schemas.openxmlformats.org/'
const rel = schemas + 'officeDocument/2006/relationships'
const mime = 'application/vnd.openxmlformats-officedocument.'
const xml = (value:string) => strToU8(declaration + value)
function escapeText(value:string) {
  if (/[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(value)) {
    throw Error('文字含有不支持的控制字符，请先清理原文。')
  }
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function relation(type:string, target:string) {
  return xml(`<Relationships xmlns="${schemas}package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${type}" Target="${target}"/></Relationships>`)
}

// Only generate fresh packages from plain text. No archive input, links or formulas.
export function compile(docs:SkillDocument[], format:'docx'|'xlsx') {
  if (!docs.length || docs.length > 8 || docs.reduce((n,d) => n + d.text.length, 0) > 131072) throw Error('资料超出限制')
  const word = format === 'docx'
  const main = word ? 'word/document.xml' : 'xl/workbook.xml'
  const type = word ? 'wordprocessingml.document' : 'spreadsheetml.sheet'
  const sheet = word ? '' : `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="${mime}spreadsheetml.worksheet+xml"/>`
  const files:Record<string, Uint8Array> = {
    '[Content_Types].xml': xml(`<Types xmlns="${schemas}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/${main}" ContentType="${mime}${type}.main+xml"/>${sheet}</Types>`),
    '_rels/.rels': relation('officeDocument',main),
  }
  const lines = docs.map(doc => doc.text.split(/\r\n?|\n/))
  if (lines.reduce((n,rows) => n + rows.length, 0) > 4096) throw Error('最多导出 4096 行，请减少所选资料。')
  if (word) {
    const paragraph = (value:string, title=false) => {
      const text = escapeText(value).replaceAll('\t','</w:t><w:tab/><w:t xml:space="preserve">')
      const style = title ? '<w:rPr><w:b/><w:sz w:val="32"/></w:rPr>' : ''
      return `<w:p><w:r>${style}<w:t xml:space="preserve">${text}</w:t></w:r></w:p>`
    }
    const body = docs.map((doc,i) => paragraph(doc.name,true) + lines[i].map(line => paragraph(line)).join('')).join('')
    files[main] = xml(`<w:document xmlns:w="${schemas}wordprocessingml/2006/main"><w:body>${body}<w:sectPr/></w:body></w:document>`)
  } else {
    const ns = schemas + 'spreadsheetml/2006/main'
    files[main] = xml(`<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="资料汇编" sheetId="1" r:id="rId1"/></sheets></workbook>`)
    files['xl/_rels/workbook.xml.rels'] = relation('worksheet','worksheets/sheet1.xml')
    let index = 0
    const row = (values:string[]) => {
      const id = ++index
      const cells = values.map((value,i) => {
        if (value.length > 32767) throw Error('单行超过 Excel 单元格上限，请改用 Word。')
        const text = escapeText(value).replace(/_x[0-9a-f]{4}_/gi, part => '_x005F_' + part.slice(1))
        return `<c r="${'ABC'[i]}${id}" t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`
      })
      return `<row r="${id}">${cells.join('')}</row>`
    }
    const rows = row(['来源','行号','正文']) + docs.map((doc,i) =>
      lines[i].map((line,j) => row([doc.name,String(j+1),line])).join('')).join('')
    files['xl/worksheets/sheet1.xml'] = xml(`<worksheet xmlns="${ns}"><cols><col min="1" max="1" width="26" customWidth="1"/><col min="3" max="3" width="80" customWidth="1"/></cols><sheetData>${rows}</sheetData></worksheet>`)
  }
  return zipSync(files,{level: 3})
}
