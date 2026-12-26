import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { verify } from './yunxiu-report.mjs'

if (process.argv.slice(2).join(' ') !== '--offline') throw Error('仅支持 --offline 隔离测试')
const require = createRequire(import.meta.url)
const dir = resolve('output/workbench/yunxiu')
const run = spawnSync(process.execPath, [
  require.resolve('@playwright/test/cli'), 'test', '--config', 'e2e/workbench/playwright.config.ts',
  'yunxiu.spec.ts', '--output', dir
], { stdio: 'inherit' })
if (run.status !== 0) process.exit(run.status || 1)
verify(JSON.parse(readFileSync(resolve(dir, 'report.json'), 'utf8')))
