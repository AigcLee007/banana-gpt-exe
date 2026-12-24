import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

// Q1 checks completeness only. A reviewer still needs to examine the referenced evidence.
export const keys = Object.freeze(['V1', 'V2', 'V3', 'legacy', 'singleKey', 'nativeRoutes', 'codex',
  'creative', 'billing', 'credentials', 'permissions', 'recovery', 'documents', 'browser',
  'nativeDesktop', 'extensions', 'winX64', 'macArm', 'macIntel', 'update'])

export function missing(rows, build) {
  return keys.filter(key => {
    if (typeof build !== 'string' || !build.trim() || !rows || !Object.hasOwn(rows, key)) return true
    const row = rows[key]
    return row?.pass !== true || row.build !== build || typeof row.ref !== 'string' || !row.ref.trim()
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const report = JSON.parse(readFileSync(process.argv[2], 'utf8'))
    const gaps = missing(report, process.argv[3])
    if (gaps.length) {
      console.error('缺少当前构建的有效记录', gaps.join(', '))
      process.exitCode = 1
    } else console.log('20 项字段齐全，仍需人工核验原始证据。')
  } catch {
    console.error('请提供可读取的验收表 JSON 文件路径和构建编号。')
    process.exitCode = 2
  }
}
