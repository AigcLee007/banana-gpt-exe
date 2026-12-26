import { createRequire } from 'node:module'
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'node:net'
import { execFileSync } from 'node:child_process'
import { it, expect, onTestFinished } from 'vitest'
import { projectFixture } from './projectFixture'
const { createProjectTerminal, validateProjectCommand } = createRequire(import.meta.url)('../../../electron/workbench/tools/projectTerminal.cjs')
const win = process.platform === 'win32' && process.arch === 'x64'

it('refuses unsupported executable, destructive Git, external and malformed commands', () => {
  for (const [program, ...args] of [['cmd','/c','echo'], ['npm','install','--prefix','..'], ['npm','run','abc&whoami'],
    ['git','push','origin','main'], ['git','reset','--hard'], ['git','add','../file'], ['node','-e','1'], ['node','dist/../escape.js'],
    ['node','dist/.hidden.js'], ['node','dist/node_modules/x.js'], ['node','C:/dist/cli.js']])
    expect(() => validateProjectCommand({ program, args, port: 0, action: 'run' })).toThrow('INVALID_PROJECT_COMMAND')
})

it.runIf(win)('installs offline, builds, tests, runs a server, stops on revoke and commits to an isolated repo', async () => {
  const base = projectFixture('terminal-host-')
  const root = join(base, '真实 项目')
  mkdirSync(root)
  const owner = new AbortController()
  const terminal = createProjectTerminal({ root, key: 'private-sentinel', signal: owner.signal })
  onTestFinished(async () => {
    owner.abort()
    await terminal.stop()
    rmSync(base, { recursive: true, force: true, maxRetries: 3 })
  })
  const run = (program: string, args: string[], port = 0, request = new AbortController()) =>
    terminal.execute({ program, args, action: port ? 'start' : 'run', port }, request.signal, () => {})
  mkdirSync(join(root, 'lib'))
  writeFileSync(join(root, 'lib/package.json'), JSON.stringify({ name: 'test-lib', version: '1.0.0' }))
  writeFileSync(join(root, 'lib/index.js'), 'module.exports = "installed"')
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'test-project', version: '1.0.0',
    scripts: { test: 'node verify.js', build: 'node build.js', start: 'node serve.js' }, dependencies: { 'test-lib': 'file:./lib' } }))
  writeFileSync(join(root, 'build.js'), 'require("fs").writeFileSync("result.txt",require("test-lib"))')
  writeFileSync(join(root, 'verify.js'), 'console.log("ok");console.error("private-sentinel")')
  writeFileSync(join(root, 'serve.js'), 'require("http").createServer((_,r)=>r.end("ready")).listen(+process.env.PORT,"127.0.0.1")')
  expect(await run('npm', ['install','--offline'])).toMatchObject({ exitCode: 0 })
  expect(existsSync(join(root, 'package-lock.json'))).toBe(true)
  expect(await run('npm', ['run','build'])).toMatchObject({ exitCode: 0 })
  expect(readFileSync(join(root, 'result.txt'), 'utf8')).toBe('installed')
  mkdirSync(join(root, 'dist'))
  writeFileSync(join(root, 'dist/entry.js'), 'console.log("standalone")')
  expect((await run('node', ['dist/entry.js'])).stdout.trim()).toBe('standalone')
  expect((await run('node', ['--check', 'dist/entry.js'])).exitCode).toBe(0)
  await expect(terminal.execute({ program: 'node', args: ['entry.js'], cwd: 'dist', action: 'run', port: 0 },
    owner.signal, () => {})).rejects.toThrow('INVALID_PROJECT_COMMAND')
  const tested = await run('npm', ['test'])
  expect(tested.stdout).toContain('ok')
  expect(tested.stderr).not.toContain('private-sentinel')
  expect((await run('git', ['init'])).exitCode).toBe(0)
  for (const [field, value] of [['user.name','Offline test'],['user.email','offline@example.invalid'],['commit.gpgsign','false']])
    execFileSync('git', ['config','--local',field,value], { cwd: root, windowsHide: true })
  expect((await run('git', ['switch','-c','feature/smoke'])).exitCode).toBe(0)
  expect((await run('git', ['add','--','result.txt'])).exitCode).toBe(0)
  const message = '验证 "项目" build'
  expect(await run('git', ['commit','-m',message])).toMatchObject({ exitCode: 0 })
  expect((await run('git', ['log','--oneline','-1'])).stdout).toContain(message)
  expect((await run('git', ['status','--short'])).stdout).toContain('package.json')
  writeFileSync(join(root, 'wait.js'), 'console.log("started");setInterval(()=>{},1000)')
  const request = new AbortController()
  const waiting = terminal.execute({ action: 'run', program: 'node', args: ['wait.js'], port: 0 }, request.signal,
    () => {}, () => request.abort())
  expect(await waiting).toMatchObject({ cancelled: true, running: false })
  const probe = createServer()
  await new Promise<void>(resolve => probe.listen(0, '127.0.0.1', resolve))
  const port = (probe.address() as {port: number}).port
  await new Promise<void>(resolve => probe.close(() => resolve()))
  const started = await run('npm', ['start'], port)
  expect(started).toMatchObject({ running: true, port })
  expect(await (await fetch(started.url)).text()).toBe('ready')
  await expect(run('node', ['serve.js'],port)).rejects.toThrow('PROJECT_PORT_BUSY')
  await terminal.stop()
  await expect(fetch(started.url)).rejects.toThrow()
  expect((await run('node', ['serve.js'], port)).running).toBe(true)
  owner.abort()
  await terminal.stop()
  await expect(fetch(started.url)).rejects.toThrow()
}, 90000)

it.runIf(win)('runs PowerShell in a package, keeps console state and prevents cwd escapes', async () => {
  const root = projectFixture('workspace-host-')
  const owner = new AbortController()
  const terminal = createProjectTerminal({ root, key: 'private-sentinel', signal: owner.signal })
  const cwd = 'packages/app'
  mkdirSync(join(root, cwd), { recursive: true })
  const run = (program: string, args: string[], action = 'run', folder = cwd) =>
    terminal.execute({ program, args, action, port: 0, cwd: folder }, owner.signal, () => {})
  try {
    await expect(run('powershell', ['pwd'], 'run', '../')).rejects.toThrow()
    const ps = await run('powershell', ['(Get-Location).Path | Split-Path -Leaf'])
    expect(ps.stdout.trim()).toBe('app')
    expect((await run('powershell', ['exit 13'])).exitCode).toBe(13)
    expect((await run('cmd', [], 'open')).running).toBe(true)
    await run('cmd', ['set VALUE=retained'], 'input')
    await run('cmd', ['echo %VALUE%-state'], 'input')
    await expect.poll(async () => (await run('cmd', [], 'read')).stdout).toContain('retained-state')
    expect((await run('cmd', [], 'close')).running).toBe(false)
    await expect(run('cmd', ['dir'], 'input')).rejects.toThrow('CONSOLE_CLOSED')
  } finally { owner.abort(); rmSync(root, { recursive: true, force: true, maxRetries: 3 }) }
}, 30000)
