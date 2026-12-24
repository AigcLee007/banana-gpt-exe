import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

test('offline gate requires complete evidence for every protocol without echoing raw reports', t => {
  const cwd = mkdtempSync(join(tmpdir(),'workbench-probes-'))
  t.after(() => rmSync(cwd, {recursive:true,force:true}))
  const out = join(cwd,'output','workbench')
  mkdirSync(out, {recursive:true})
  const run = (...args) => spawnSync(process.execPath,[fileURLToPath(new URL('check-probes.mjs',import.meta.url)), ...args],{cwd,encoding:'utf8'})
  const blank = JSON.parse(run('--template', 'responses').stdout)
  assert.equal(Object.keys(blank.checks).length, 14)
  assert.ok(Object.values(blank.checks).every(v => v === false))
  assert.equal(run('--template', 'invalid').status, 2)
  const missing = run()
  assert.equal(missing.status,1)
  for (const protocol of ['responses','messages','gemini']) {
    assert.ok(missing.stderr.includes(protocol))
    const fields = ['authorized','denied','revoked','native','usageRights','stream','twoTools','cancel','disconnect','billing']
    if (protocol==='responses') fields.push('codexApproval','codexDenial','codexInterrupt','codexResume')
    const checks = Object.fromEntries(fields.map(key => [key,true]))
    const report = { protocol, modelId:'synthetic', evidenceId:'fixture', checks }
    if (protocol==='responses') report.codexVersion = 'fixture'
    writeFileSync(join(out,protocol+'.json'),JSON.stringify(report))
  }
  assert.equal(run().status,0)
  const path = join(out,'responses.json')
  const original = readFileSync(path, 'utf8')
  for (const field of ['billing','codexApproval','codexDenial','codexInterrupt','codexResume']) {
    const report = JSON.parse(original)
    delete report.checks[field]
    writeFileSync(path, JSON.stringify(report))
    const result = run()
    assert.equal(result.status,1)
    assert.ok(result.stderr.includes(field))
  }
  writeFileSync(path, JSON.stringify({...JSON.parse(original), privateData:'sensitive'}))
  const extra = run()
  assert.equal(extra.status,1)
  assert.doesNotMatch(extra.stderr,/sensitive|privateData/)
  writeFileSync(path, original)
  writeFileSync(join(out,'messages.json'),JSON.stringify({protocol:'messages',checks:{billing:'true'}}))
  const partial = run()
  assert.equal(partial.status,1)
  assert.match(partial.stderr,/billing/)
  writeFileSync(join(out,'responses.json'),'sensitive invalid JSON')
  const malformed = run()
  assert.equal(malformed.status,1)
  assert.doesNotMatch(malformed.stderr,/sensitive/)
})
