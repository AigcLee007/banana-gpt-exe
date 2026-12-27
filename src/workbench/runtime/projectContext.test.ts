import { createRequire } from 'node:module'
import { expect, it, vi } from 'vitest'

const { projectContext } = createRequire(import.meta.url)('../../../electron/workbench/projectContext.cjs')
function fixture() {
  const files = {
    list: vi.fn(async () => ({ entries: ['README.md', 'package.json', 'src/main.ts', 'abc.ts'].map(path => ({ kind: 'file', path })) })),
    read: vi.fn(async (path: string) => ({ path, text: '项目文本 ' + path, next: null })),
    verify: vi.fn(),
  }
  const run = (prompt: string, previous: string[] = [], signal = new AbortController().signal) =>
    projectContext(files, [...previous.map(prompt => ({ prompt, status: 'done' })), { prompt }], [{ role: 'user', content: prompt }], signal)
  return { files, run }
}
it.each(['读取项目内容，理解项目', '读取项目，不访问外网或上级目录，不安装依赖', '不要访问互联网。分析项目结构', '先通读整个项目，不要修改文件', '不要修改文件，只读取项目内容', '帮我看看项目结构', '熟悉一下这个仓库',
  'Read this repo and explain it', 'Inspect the project structure', '这个软件怎么启动？'])('provides a bounded local overview for %s', async prompt => {
  const { files, run } = fixture()
  expect((await run(prompt)).content).toContain('项目文本 src/main.ts')
  expect(files.read.mock.calls.map(([file]) => file)).toEqual(['README.md', 'package.json', 'src/main.ts'])
})
it.each(['你好', '本轮有没有目录权限？', '项目管理怎么做？', '不要读取项目，先聊聊需求', 'do not read the repo',
  '不访问外网和项目文件', '不访问外网，不要读取项目', '禁止访问项目目录', '读 ../a.js', '看一下 C:\\private.js', '读 .env', '读 `/etc/passwd`', '看 https://example.org/src/示例.ts',
  '读一下 ../外部.js', '看一下 C:\\目录\\外部.js', '读 /其他/文件.ts', '不要打开文件夹', '只聊天，别看项目',
  '读 ../README.md', '打开 https://example.org/README.md', '请不要把项目文件发送给模型', '不读项目文件，只看上面的对话',
])('avoids unrelated or invalid file reads for %s', async prompt => {
  const { files, run } = fixture()
  expect(await run(prompt)).toBeUndefined()
  expect(files.read).not.toHaveBeenCalled()
  expect(files.list).not.toHaveBeenCalled()
})
it('respects instructions at the end of long prompts', async () => {
  const { files, run } = fixture()
  expect(await run('项目说明' + 'x'.repeat(1210) + '。不要读取任何本地文件。')).toBeUndefined()
  expect(files.list).not.toHaveBeenCalled()
})
it('does not confuse 分别读取 with a request to skip project files', async () => {
  const { files, run } = fixture()
  await run('请分别读取 README.md 和 src/main.ts')
  expect(files.read.mock.calls.map(([file]) => file)).toEqual(['README.md', 'src/main.ts'])
})
it.each([
  ['请读一下 计算.js', '计算.js'], ['解释 src/示例.ts 的内容', 'src/示例.ts'],
  ['帮我看看src/示例.ts怎么写的', 'src/示例.ts'], ['解释一下计算器/逻辑.py', '计算器/逻辑.py'],
  ['看一下 .\\文档\\快速上手.md', '文档/快速上手.md'], ['总结 “使用 说明.md”', '使用 说明.md'],
  ['读一下src/App.tsx里的入口', 'src/App.tsx'], ['读一下src/a.test.ts。', 'src/a.test.ts'],
])('accepts unambiguous project-relative file mentions in %s', async (prompt, path) => {
  const { files, run } = fixture()
  const result = await run(prompt)
  expect(files.list).not.toHaveBeenCalled()
  expect(files.read.mock.calls.map(([file]) => file)).toEqual([path])
  expect(result.content).toContain('项目文本 ' + path)
})
it('samples source in a small project with no conventional entry or manifest', async () => {
  const { files, run } = fixture()
  files.list.mockResolvedValue({ entries: ['notes.txt', 'logo.png', '加法.js', 'src/math.py', 'style.css', 'extra.java']
    .map(path => ({ kind: 'file', path })) })
  const result = await run('理解项目')
  expect(result.content).toContain('项目文本 加法.js')
  expect(result.content).toContain('项目文本 src/math.py')
  expect(result.content).not.toMatch(/项目文本 (notes|logo)/)
  expect(files.read.mock.calls.length).toBeLessThanOrEqual(3)
})
it('reads only requested relative paths, supports continuation and checks cancellation', async () => {
  const { files, run } = fixture()
  const result = await run('继续', ['读一下 `src/示例 界面.tsx`', '继续'])
  expect(result.content).toContain('项目文本 src/示例 界面.tsx')
  expect(files.read).toHaveBeenCalledTimes(1)
  expect(files.list).not.toHaveBeenCalled()
  await expect(run('读一下 README.md', [], AbortSignal.abort())).rejects.toThrow()
  expect(files.read).toHaveBeenCalledTimes(1)
})

it('does not pre-read progress when denied, or skip verification on a compound request', async () => {
  const { files, run } = fixture()
  files.list.mockResolvedValue({ entries: [{ kind: 'file', path: 'progress.md' }] })
  expect(await run('不要读取项目，只聊开发进度')).toBeUndefined()
  expect(files.list).not.toHaveBeenCalled()
  expect((await run('对照代码核对项目开发进度')).summary).toBe(false)
  expect(files.read).toHaveBeenCalledWith('progress.md', 0)
})
