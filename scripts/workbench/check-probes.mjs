// scripts/workbench/check-probes.mjs
import { readFileSync } from 'node:fs'
import { blankReport, protocols } from './probe-fields.mjs'
const args = process.argv.slice(2)
if (args.length === 2 && args[0] === '--template' && protocols.includes(args[1])) {
  console.log(JSON.stringify(blankReport(args[1]), null, 2))
} else if (args.length) {
  console.error('Usage: node scripts/workbench/check-probes.mjs [--template responses|messages|gemini]')
  process.exitCode = 2
} else for (const protocol of protocols) {
  let report
  try {
    report = JSON.parse(readFileSync('output/workbench/' + protocol + '.json', 'utf8'))
    if (!report || typeof report !== 'object' || Array.isArray(report)) throw Error()
  } catch {
    process.exitCode = 1
    console.error(protocol, '缺少联测记录或格式无效')
    continue
  }
  const template = blankReport(protocol)
  const checks = Object.keys(template.checks)
  const fields = ['modelId', 'evidenceId']
  if (protocol === 'responses') fields.push('codexVersion')
  const missing = fields.filter(k => typeof report[k] !== 'string' || !report[k].trim())
  if (report.protocol !== protocol) missing.push('protocol')
  const failed = checks.filter(k => report.checks?.[k] !== true)
  if (Object.keys(report).some(k => !Object.hasOwn(template, k)) ||
      Object.keys(report.checks ?? {}).some(k => !checks.includes(k))) missing.push('unexpectedFields')
  if (missing.length || failed.length) {
    process.exitCode = 1
    console.error(protocol, '检查未通过', [...missing, ...failed])
  } else console.log(protocol, '记录齐全')
}
