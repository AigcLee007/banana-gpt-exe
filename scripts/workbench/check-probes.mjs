// scripts/workbench/check-probes.mjs
import { readFileSync } from 'node:fs'
const base = ['authorized', 'denied', 'revoked', 'native', 'usageRights', 'stream',
  'twoTools', 'cancel', 'disconnect', 'billing']
for (const protocol of ['responses', 'messages', 'gemini']) {
  let report
  try {
    report = JSON.parse(readFileSync('output/workbench/' + protocol + '.json', 'utf8'))
    if (!report || typeof report !== 'object' || Array.isArray(report)) throw Error()
  } catch {
    process.exitCode = 1
    console.error(protocol, '缺少联测记录或格式无效')
    continue
  }
  const checks = protocol === 'responses'
    ? [...base, 'codexApproval', 'codexDenial', 'codexInterrupt', 'codexResume'] : base
  const fields = ['modelId', 'evidenceId']
  if (protocol === 'responses') fields.push('codexVersion')
  const missing = fields.filter(k => typeof report[k] !== 'string' || !report[k].trim())
  if (report.protocol !== protocol) missing.push('protocol')
  const failed = checks.filter(k => report.checks?.[k] !== true)
  if (missing.length || failed.length) {
    process.exitCode = 1
    console.error(protocol, '检查未通过', [...missing, ...failed])
  } else console.log(protocol, '记录齐全')
}
