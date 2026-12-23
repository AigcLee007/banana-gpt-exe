import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sandbox from '../../electron/workbench/sandbox.cjs'
import { summarizeWindows } from './windows-evidence.mjs'

test('Windows AppContainer sibling access, loopback observation and job cleanup', {
  skip: process.platform !== 'win32' || process.arch !== 'x64',
}, t => {
  const root = mkdtempSync(join(tmpdir(), 'aittco-r2-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }))
  const compiler = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
  const source = fileURLToPath(new URL('WindowsIsolation.cs', import.meta.url))
  const executable = join(root, 'Diagnostic.exe')
  const options = { cwd: root, windowsHide: true, timeout: 30000, encoding: 'utf8' }
  const snapshot = fileURLToPath(new URL('WindowsSnapshot.cs', import.meta.url))
  execFileSync(compiler, ['/nologo', '/platform:x64', '/main:WindowsIsolation', `/out:${executable}`, source, snapshot], options)
  const { SystemRoot, TEMP, TMP, USERPROFILE, LOCALAPPDATA, APPDATA, windir } = process.env
  const env = { SystemRoot, TEMP, TMP, USERPROFILE, LOCALAPPDATA, APPDATA, windir }
  const report = JSON.parse(execFileSync(executable, [], { ...options, env }))
  const evidence = summarizeWindows(report)
  t.diagnostic(JSON.stringify(evidence))
  assert.equal(evidence.networkIsolation, 'unverified')
  const scope = { runId: 'run', projectId: 'project', accountId: 'account' }
  assert.equal(sandbox.createSandbox({ probe: () => report }).acquire(scope), null)
})
