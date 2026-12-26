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
it.each(['读取项目内容，理解项目', '先通读整个项目，不要修改文件', '帮我看看项目结构', '熟悉一下这个仓库',
  'Read this repo and explain it', 'Inspect the project structure', '这个软件怎么启动？'])('provides a bounded local overview for %s', async prompt => {
  const { files, run } = fixture()
  expect((await run(prompt)).content).toContain('项目文本 src/main.ts')
  expect(files.read.mock.calls.map(([file]) => file)).toEqual(['README.md', 'package.json', 'src/main.ts'])
})
it.each(['你好', '本轮有没有目录权限？', '项目管理怎么做？', '不要读取项目，先聊聊需求', 'do not read the repo',
  '读 ../a.js', '看一下 C:\\private.js', '读 .env', '读 `/etc/passwd`'])('avoids unrelated or invalid file reads for %s', async prompt => {
  const { files, run } = fixture()
  expect(await run(prompt)).toBeUndefined()
  expect(files.read).not.toHaveBeenCalled()
  expect(files.list).not.toHaveBeenCalled()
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
