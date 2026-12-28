import { expect, it } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import { compile } from './compile'

const docs = [{name:'云岫春茶.txt',text:' A & <B>\r\n=SUM(A1:A2)\n\t中文 🍵'}]
it('writes Word paragraphs and escapes markup without external links', () => {
  const files = unzipSync(compile(docs,'docx'))
  expect(strFromU8(files['_rels/.rels'])).toContain('Target="word/document.xml"')
  const body = strFromU8(files['word/document.xml'])
  expect(body).toContain('云岫春茶')
  expect(body).toContain(' A &amp; &lt;B&gt;')
  expect(body).toContain('<w:tab/>')
  expect(body.match(/<w:p>/g)).toHaveLength(4)
})
it('preserves cell text without activating formula-like input', () => {
  const files = unzipSync(compile(docs,'xlsx'))
  const sheet = strFromU8(files['xl/worksheets/sheet1.xml'])
  expect(sheet).toContain('r="C3" t="inlineStr"><is><t xml:space="preserve">=SUM(A1:A2)')
  expect(sheet).not.toContain('<f>')
  expect(sheet).toContain('中文 🍵')
  expect(strFromU8(files['xl/_rels/workbook.xml.rels'])).toContain('worksheets/sheet1.xml')
})
it('refuses malformed or oversized text instead of truncating', () => {
  const file = (text:string) => [{name:'a',text}]
  expect(() => compile(file('a\0b'),'docx')).toThrow()
  expect(() => compile(file('a'.repeat(32768)),'xlsx')).toThrow()
  expect(() => compile(file('\n'.repeat(4096)),'docx')).toThrow()
})
