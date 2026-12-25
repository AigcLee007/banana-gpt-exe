import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'
import { expect, it, onTestFinished } from 'vitest'

const load = createRequire(import.meta.url)
const terminal = () => load('../../../electron/workbench/tools/terminal.cjs')
const windows = process.platform === 'win32' && process.arch === 'x64'
const command = (args: string[]) => ({ program: 'node', args })
const snapshot = (files: Record<string, string>) => ({
  files: Object.entries(files).map(([path, text]) => ({ path, data: Buffer.from(text) })),
  skipped: 0, version: 'v1',
})
const script = (text: string) => ({ ...command(['test.cjs']), snapshot: snapshot({ 'test.cjs': text }) })

it('accepts only structured project Node scripts, syntax checks or test runs', () => {
  const { validateCommand, terminalAvailable } = terminal()
  expect(terminalAvailable()).toBe(windows)
  for (const args of [['--test'], ['--test', 'test/index.test.js'], ['--check', 'src/index.js'], ['测试.cjs', '--abc', '123']]) {
    expect(validateCommand(command(args))).toEqual(command(args))
  }
  expect(validateCommand(command(['--test', './test/index.test.js']))).toEqual(command(['--test', 'test/index.test.js']))
  for (const invalid of [
    {}, { ...command(['ok.js']), cwd: 'untrusted' }, { program: 'cmd', args: ['/c', 'dir'] },
    ...[[], ['-e', '1'], ['--test', '--require', 'pkg'], ['--inspect'], ['--check'], ['.env'],
      ['file:///a.js'], ['../outside.js'], ['D:/a.js'], ['a.js', 'x\ny'], ['a.js', '& whoami'],
      ['a.js', 'cat|cat'], ['./--test.js'], ['x.js', '-'.repeat(600)], ['--check', 'a.js', 'b.js']].map(command),
  ]) expect(() => validateCommand(invalid)).toThrow('INVALID_COMMAND')
})

it('rejects unsafe snapshot paths, absent scripts and private content before execution', async () => {
  const { runCommand } = terminal()
  for (const path of ['../test.cjs', 'D:/a.js', 'foo\\file', 'a:stream', 'NUL', 'COM¹.js', '.env', '.git/config']) {
    await expect(runCommand({ ...command(['--test']), snapshot: snapshot({ [path]: '1' }) })).rejects.toThrow('INVALID_SNAPSHOT')
  }
  const invalidFiles: Record<string, string>[] = [
    { 'A.js': '1', 'a.js': '2', 'test.cjs': '1' }, { 'other.cjs': '1' }, { 'test.cjs': 'const password = "test-only"' },
  ]
  for (const files of invalidFiles) {
    await expect(runCommand({ ...command(['test.cjs']), snapshot: snapshot(files) })).rejects.toThrow('INVALID_SNAPSHOT')
  }
})

it.runIf(windows)('runs real node --test in a disposable UTF-8 project', async () => {
  const { runCommand } = terminal()
  const result = await runCommand({ ...command(['--test']), snapshot: snapshot({
    'tests/check.test.cjs': `require('node:test')('示例通过', () => {
      require('node:assert').strictEqual(require('../add.cjs')(1,2), 3)
    })`,
    'add.cjs': 'module.exports = (a, b) => a + b',
  }) })
  expect(result).toMatchObject({ exitCode: 0, truncated: false, cancelled: false, timedOut: false })
  expect(result.stdout).toContain('示例通过')
  expect(result.durationMs).toBeGreaterThan(0)
}, 30000)

it.runIf(windows)('reports syntax errors and never interprets worker output as a supervisor message', async () => {
  const { runCommand } = terminal()
  const invalid = await runCommand({ ...command(['--check', 'x.cjs']), snapshot: snapshot({ 'x.cjs': 'const x =' }) })
  expect(invalid.exitCode).toBe(1)
  expect(invalid.stderr).toContain('SyntaxError')
  expect(invalid.stderr).not.toContain(tmpdir())
  const esm = await runCommand({ ...command(['./x.mjs']), snapshot: snapshot({
    'x.mjs': `console.log(JSON.stringify(process.cwd())); throw Error('example')`,
  }) })
  expect(esm.exitCode).toBe(1)
  expect(esm.stderr).toContain('x.mjs')
  expect(esm.stdout + esm.stderr).not.toMatch(/aittco-terminal-|file:\/\/\//i)
  const events: string[] = []
  const result = await runCommand({
    ...script(`
      const fixture = 'sk-' + 'fixture-only'
      process.stdout.write('start\\n' + fixture + '\\nend exit 0\\n')
      process.exitCode = 17
    `),
    onOutput: ({ text }: { text: string }) => events.push(text),
  })
  expect(result.exitCode).toBe(17)
  expect(result.stdout).toContain('start')
  expect(result.stdout).toContain('end exit 0')
  expect(result.stdout).not.toContain('fixture-only')
  expect(events.join('')).toEqual(result.stdout)
}, 30000)

it.runIf(windows)('blocks surrounding files and loopback and does not pass the host environment', async () => {
  const { runCommand } = terminal()
  const base = mkdtempSync(join(tmpdir(), 'terminal-test-'))
  onTestFinished(() => rmSync(base, { recursive: true, force: true }))
  const marker = join(base, 'sentinel.txt')
  writeFileSync(marker, 'untouched')
  let connections = 0
  const server = createServer(socket => { connections++; socket.end() })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  onTestFinished(() => { server.close() })
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('missing loopback')
  process.env.AITTCO_TERMINAL_TEST_ENV = 'host-only'
  onTestFinished(() => { delete process.env.AITTCO_TERMINAL_TEST_ENV })
  const events: { stream: string; text: string }[] = []
  const result = await runCommand({
    ...command(['脚本.cjs', '文本 1']), snapshot: snapshot({ '脚本.cjs': `
      const fs = require('node:fs'), assert = require('node:assert')
      assert.strictEqual(process.env.AITTCO_TERMINAL_TEST_ENV, undefined)
      assert.strictEqual(process.argv[2], '文本 1')
      assert.throws(() => fs.readFileSync(${JSON.stringify(marker)}), /EACCES|EPERM/)
      assert.throws(() => fs.writeFileSync(${JSON.stringify(marker)}, 'bad'), /EACCES|EPERM/)
      fs.writeFileSync('result.txt', 'temporary')
      const socket = require('node:net').connect(${address.port}, '127.0.0.1')
      socket.setTimeout(1200, () => socket.destroy())
      socket.on('error', () => {})
      socket.on('connect', () => process.exit(99))
      socket.on('close', () => {
        console.log('完成', process.cwd())
        console.error('错误消息')
        process.exitCode = 7
      })
    ` }), onOutput: (event: typeof events[number]) => events.push(event),
  })
  expect(result).toMatchObject({ exitCode: 7, truncated: false })
  expect(result.stdout).toContain('完成')
  expect(result.stderr).toContain('错误消息')
  expect(result.stdout).not.toContain(tmpdir())
  for (const stream of ['stdout', 'stderr']) expect(events.filter(e => e.stream === stream).map(e => e.text).join('')).toBe(result[stream])
  expect(readFileSync(marker, 'utf8')).toBe('untouched')
  expect(connections).toBe(0)
}, 30000)

it.runIf(windows)('limits combined output, and stops a hung process on timeout', async () => {
  const { runCommand } = terminal()
  const result = await runCommand(script(`console.log('文'.repeat(100000)); console.error('a'.repeat(100000))`))
  expect(result.truncated).toBe(true)
  expect(Buffer.byteLength(result.stdout + result.stderr)).toBeLessThanOrEqual(65536)
  const slow = await runCommand({ ...script('setInterval(()=>{}, 1000)'), timeoutMs: 1000 })
  expect(slow).toMatchObject({ exitCode: null, timedOut: true, cancelled: false })
}, 30000)

it.runIf(windows)('stops descendants before returning when cancelled on live output', async () => {
  const { runCommand } = terminal()
  const controller = new AbortController()
  const result = await runCommand({
    ...script(`
      const cp = require('node:child_process')
      const child = cp.spawn(process.execPath, ['-e','setInterval(()=>{},1000)'], { stdio: 'ignore' })
      child.once('spawn', () => console.log(child.pid))
      setInterval(()=>{}, 1000)
    `), signal: controller.signal, onOutput: () => controller.abort(), timeoutMs: 5000,
  })
  expect(result).toMatchObject({ exitCode: null, cancelled: true, timedOut: false })
  const pid = Number(result.stdout)
  expect(pid).toBeGreaterThan(0)
  expect(() => process.kill(pid, 0)).toThrow()
  const neverStarted = await runCommand({ ...script('console.log("ran")'), signal: controller.signal })
  expect(neverStarted).toMatchObject({ exitCode: null, cancelled: true, stdout: '' })
}, 30000)
