const test = require('node:test')
const assert = require('node:assert/strict')
const { documentType } = require('./policy.cjs')
test('只接受约定格式，拒绝伪装后缀和带宏类型', () => {
  assert.equal(documentType('春茶报价.XLSX'), 'xlsx')
  for (const name of ['a.xlsm','a.docx.exe','a.pdf:payload','a.pdf.','a.doc','../a.docx','CON.pdf','x:foo.pptx','.docx']) {
    assert.equal(documentType(name), null)
  }
})
