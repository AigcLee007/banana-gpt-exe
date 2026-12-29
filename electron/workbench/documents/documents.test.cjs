const test = require('node:test')
const assert = require('node:assert/strict')
const { documentType } = require('./policy.cjs')
test('只接受约定格式，拒绝伪装后缀和带宏类型', () => {
  assert.equal(documentType('春茶报价.XLSX'), 'xlsx')
  for (const name of ['a.xlsm','a.docx.exe','a.pdf:payload','a.pdf.','a.doc','../a.docx','CON.pdf','x:foo.pptx','.docx']) {
    assert.equal(documentType(name), null)
  }
})

test('limit input and cover sizes before starting the sandbox', () => {
  const { validate } = require('./host.cjs')
  const read = {kind:'read',name:'茶.docx',bytes:new Uint8Array(10)}
  assert.ok(validate(read))
  for (const bytes of [[],new Uint8Array(),new Uint8Array(8388609)]) assert.ok(!validate({...read,bytes}))
  assert.ok(!validate({...read,name:'../a.pdf'}))
  assert.ok(!validate({kind:'export',token:'x',format:'pdf',cover:read.bytes}))
  assert.ok(!validate({kind:'export',token:'x',format:'pptx',cover:new Uint8Array(2097153)}))
})
