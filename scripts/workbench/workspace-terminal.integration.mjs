// Windows opt-in integration. Requires local pnpm and Yarn Classic (or a primed Corepack).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import terminal from '../../electron/workbench/tools/projectTerminal.cjs'

for (const manager of ['npm', 'pnpm', 'yarn']) {
  test(manager + ' installs two local packages and runs a selected package script', {
    skip: process.platform !== 'win32' || process.arch !== 'x64',
  }, async () => {
    const parent = join(realpathSync.native(process.cwd()), 'output', 'workbench')
    mkdirSync(parent, { recursive: true })
    const root = mkdtempSync(join(parent, 'multi-' + manager + '-'))
    const pkg = (folder, data) => {
      mkdirSync(join(root, folder), { recursive: true })
      writeFileSync(join(root, folder, 'package.json'), JSON.stringify({ version: '1.0.0', ...data }))
    }
    pkg('', { name: 'multi', private: true, workspaces: ['packages/*'],
      ...(manager === 'yarn' && { packageManager: 'yarn@1.22.22' }) })
    if (manager === 'pnpm') writeFileSync(join(root, 'pnpm-workspace.yaml'), "packages:\n  - 'packages/*'\n")
    pkg('packages/lib', { name: '@demo/lib' })
    pkg('packages/app', { name: '@demo/app', scripts: { build: 'node build.js' },
      dependencies: { '@demo/lib': manager === 'pnpm' ? 'workspace:*' : '1.0.0' } })
    writeFileSync(join(root, 'packages/lib/index.js'), 'module.exports="local-library"')
    writeFileSync(join(root, 'packages/app/build.js'), 'require("fs").writeFileSync("result.txt",require("@demo/lib"))')
    const owner = new AbortController()
    const host = terminal.createProjectTerminal({ root, signal: owner.signal, key: 'fixture-secret' })
    async function run(args, cwd = '') {
      const result = await host.execute({ program: manager, args, action: 'run', cwd, port: 0 }, owner.signal, () => {})
      assert.equal(result.exitCode, 0, result.stderr + result.stdout)
    }
    try {
      await run(['install', '--offline', '--ignore-scripts', ...(manager === 'pnpm' ? ['--no-frozen-lockfile'] : [])])
      await run(manager === 'pnpm' ? ['--filter', '@demo/app', 'run', 'build'] :
        manager === 'yarn' ? ['workspace', '@demo/app', 'run', 'build'] : ['run', 'build', '-w', '@demo/app'])
      assert.equal(readFileSync(join(root, 'packages/app/result.txt'), 'utf8'), 'local-library')
      await run(['run', 'build'], 'packages/app')
    } finally { owner.abort() }
  })
}
