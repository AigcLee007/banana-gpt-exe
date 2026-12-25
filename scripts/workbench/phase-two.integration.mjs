// Native Windows project, Git, SQLite, AppContainer and Electron. Only the site
// and the directory / undo dialog answers are supplied by the test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, writeFile, readFile, realpath, appendFile } from 'node:fs/promises'
import { launch } from './agent-fixture.mjs'

const win = process.platform === 'win32' && process.arch === 'x64'
const original = '// 用户保留的注释\nexports.sum = (a,b) => a - b\n'
const repaired = original.replace('a - b', 'a + b')
const run = { name: 'run_command', args: { program: 'node', args: ['--test'] } }
const read = { name: 'read_file', args: { path: 'src/sum.js', offset: 0 } }
const edit = { name: 'edit_file', args: { path: 'src/sum.js', version: '$recent', find: 'a - b', replace: 'a + b' } }
const create = { name: 'edit_file', args: { path: 'fix.md', version: 'new', find: '', replace: '加法已修复。\n' } }
const list = { name: 'list_project', args: { folder: '', offset: 0 } }
const diff = { name: 'git_diff', args: { path: '' } }
const last = { text: '已修复加法，原测试复测成功。' }
const steps = ['核对算术实现和已有改动', '运行测试确认加法失败', '只修复加法运算符', '复测并审阅实际差异']
const plan = current => ({ name: 'update_plan', args: { steps: steps.map((step, index) => ({
  step, status: index < current ? 'completed' : index === current ? 'in_progress' : 'pending',
})) } })

async function sample() {
  const dir = resolve('output/playwright')
  await mkdir(dir, { recursive: true })
  const out = await mkdtemp(join(dir, 'workbench-code-'))
  console.log('Evidence', out)
  const root = join(out, '算术示例')
  const git = (...args) => execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false',
    '-c', 'core.hooksPath=' + join(out, 'no-hooks'), '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
    ...args], { cwd: root, windowsHide: true, encoding: 'utf8' })
  const source = join(root, 'src', 'sum.js')
  await mkdir(join(root, 'src'), { recursive: true })
  await writeFile(source, 'exports.sum = (a,b) => a - b\n')
  await writeFile(join(root, 'package.json'), '{"private":true,"type":"commonjs"}\n')
  await writeFile(join(root, 'sum.test.js'), "require('node:test')('加法', () => require('node:assert/strict').equal(require('./src/sum').sum(2,3),5))\n")
  await writeFile(join(root, 'notes.txt'), '0123456789\n'.repeat(775) + '边界示例 · 搜索定位\n')
  await writeFile(join(root, 'README.md'), '加法示例\n')
  git('init', '-q')
  git('add', '.')
  git('commit', '-qm', 'sample')
  await writeFile(join(root, 'README.md'), '已暂存的说明\n')
  git('add', 'README.md')
  await writeFile(source, original)
  await writeFile(join(root, '草稿.md'), '未跟踪的草稿\n')
  await writeFile(join(root, '.env'), 'private-test-data')
  const index = await readFile(join(root, '.git', 'index'))
  const verify = async text => {
    assert.equal(await readFile(source, 'utf8'), text)
    assert.equal(await readFile(join(root, '草稿.md'), 'utf8'), '未跟踪的草稿\n')
    assert.equal(await readFile(join(root, 'README.md'), 'utf8'), '已暂存的说明\n')
    assert.deepEqual(await readFile(join(root, '.git', 'index')), index)
  }
  return { out, root: await realpath(root), source, verify, profile: join(out, 'profile') }
}

async function desktop(project, testBody, restart = false) {
  const { out, root, profile } = project
  const ui = await launch(profile)
  const { app, page, button } = ui
  try {
    await app.evaluate(({ BrowserWindow, dialog }, root) => {
      const owner = BrowserWindow.getAllWindows()[0]
      const native = { approvals: [], replies: [] }
      Reflect.set(globalThis, 'undoFixture', native)
      dialog.showOpenDialog = async (window, options) => {
        if (window !== owner || options.properties?.join() !== 'openDirectory') throw Error('unexpected picker')
        return { canceled: false, filePaths: [root] }
      }
      dialog.showMessageBox = async (window, options) => {
        if (window !== owner || options.type !== 'warning' || options.cancelId !== 0 || options.defaultId !== 0 ||
            options.buttons.join() !== '取消,确认撤销' || !native.replies.length) throw Error('unexpected approval')
        native.approvals.push(options)
        return { response: native.replies.shift(), checkboxChecked: false }
      }
    }, root)
    if (!restart) {
      await button('连接本站 API Key').click()
      await page.getByLabel('本站 API Key', { exact: true }).fill('offline-task-only-1234')
      await button('验证并保存').click()
      await page.getByText('网关返回 5 个模型').waitFor()
      await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click()
    }
    const tab = name => page.getByRole('tab', { name: new RegExp('^' + name) }).click()
    const snap = async name => {
      await page.mouse.move(1, 1)
      await page.screenshot({ path: join(out, name + '.png') })
    }
    const bind = async () => {
      await tab('变更')
      await button('选择文件夹').click()
      await page.getByRole('heading', { name: '算术示例', exact: true }).waitFor()
    }
    const permission = page.getByLabel('本轮目录权限', { exact: true })
    const dialog = page.getByRole('dialog', { name: /确认运行命令|确认修改文件|确认新建文件/ })
    const allow = async (expected, shot) => {
      await dialog.filter({ hasText: expected }).waitFor({ timeout: 30000 })
      if (shot) await snap(shot)
      await dialog.getByRole('button', { name: '允许本次' }).click()
    }
    const undoReply = value => app.evaluate((_, value) => Reflect.get(globalThis, 'undoFixture').replies.push(value), value)
    const approvals = () => app.evaluate(() => Reflect.get(globalThis, 'undoFixture').approvals)
    await testBody({ ...ui, tab, snap, bind, permission, dialog, allow, undoReply, approvals })
    assert.equal((await ui.inspect()).queue.length, 0)
    assert.doesNotMatch(JSON.stringify((await ui.inspect()).posts), /private-test-data|offline-task-only-1234/)
    assert.doesNotMatch(await page.evaluate(() => JSON.stringify(localStorage)), /用户保留的注释|private-test-data|offline-task-only-1234/)
  } catch (error) {
    console.log('Current page', (await page.locator('#atstudio').innerText().catch(() => '')).slice(-1800))
    await page.screenshot({ path: join(out, 'failure.png') }).catch(() => {})
    throw error
  } finally { await app.close() }
}

test('real Codex and Windows tools repair a failing test, review Git and restore the original dirty tree after restart',
  { skip: !win, timeout: 180000 }, async () => {
    const project = await sample()
    await desktop(project, async ({ page, button, tab, snap, bind, select, agent, permission, queue, editor, inspect, answer, allow, progress, dialog }) => {
      await bind()
      await button('浏览文件').click()
      await button('打开 src/sum.js').click()
      await page.getByRole('region', { name: '文件内容' }).getByText(/用户保留的注释/).waitFor()
      await snap('file')
      await page.getByLabel('搜索项目内容').fill('sum(2,3)')
      await button('查找').click()
      await page.getByRole('button', { name: /sum.test.js.*第 1 行/ }).waitFor()
      await snap('search')
      await page.getByLabel('搜索项目内容').fill('搜索定位')
      await button('查找').click()
      await button('打开 notes.txt 第 776 行').click()
      await page.getByText(/第 2 页 · 命中第 776 行/).waitFor()
      assert.equal(await page.locator('.ats-code-browser mark').innerText(), '搜索定位')
      await button('上一页').click()
      await page.getByText(/第 1 页 · 还有后文/).waitFor()
      await button('下一页').click()
      await page.getByText(/第 2 页 · 命中第 776 行/).waitFor()
      await snap('hit')
      await button('审阅变更').click()
      const git = page.getByRole('region', { name: 'Git 差异' })
      await git.getByText('README.md', { exact: true }).waitFor()
      assert.match(await git.innerText(), /未跟踪/)
      assert.match(await git.innerText(), /未暂存/)
      assert.doesNotMatch(await git.innerText(), /\.env/)
      assert.equal((await inspect()).posts.length, 0)
      await agent()
      await select('Claude Sonnet 5.6')
      await permission.selectOption('edit')
      await select('GPT-6.3 Astra')
      assert.equal(await permission.inputValue(), '')
      await tab('终端')
      await button('填入测试修复任务').click()
      assert.match(await editor.inputValue(), /node --test/)
      await page.getByText(/测试修复草稿尚未授权/).waitFor()
      assert.equal(await button('发送消息').isDisabled(), true)
      await editor.press('Enter')
      await permission.selectOption('read')
      await editor.press('Enter')
      assert.equal(await button('发送消息').isDisabled(), true)
      assert.equal((await inspect()).posts.length, 0)
      await snap('template')
      await permission.selectOption('edit')
      assert.equal(await button('发送消息').isEnabled(), true)
      await tab('变更')
      await button('浏览文件').click()
      await button('打开 src/sum.js').click()
      await page.getByRole('region', { name: '文件内容' }).getByText(/用户保留的注释/).waitFor()
      await queue(list, { name: 'search_project', args: { query: 'sum(2,3)' } },
        { name: 'read_file', args: { path: 'sum.test.js', offset: 0 } }, read, diff,
        plan(1), run, plan(2), read, edit, plan(3), run, diff, plan(4), last)
      await snap('grant')
      await editor.press('Enter')
      await dialog.getByText(steps[1]).waitFor({ timeout: 30000 })
      assert.match(await dialog.innerText(), /价格未知/)
      assert.equal(await dialog.evaluate(el => document.activeElement === el.querySelector('h2')), true)
      await page.keyboard.press('Enter')
      await allow('node --test', 'command')
      await dialog.getByText(steps[2]).waitFor()
      await allow('+exports.sum', 'edit')
      await dialog.getByText(steps[3]).waitFor()
      await allow('node --test')
      await project.verify(repaired)
      await answer(last.text)
      assert.equal(await permission.inputValue(), '')
      const { posts } = await inspect()
      assert.equal(posts.length, 15)
      assert.ok(posts.every(p => p.path === '/v1/responses' && p.body.store === false))
      const results = posts.at(-1).body.input.filter(item => item.type === 'function_call_output').map(item => JSON.parse(item.output))
      assert.equal(results.find(r => r.matches)?.matches[0].path, 'sum.test.js')
      const commands = results.filter(r => 'exitCode' in r)
      assert.deepEqual(commands.map(r => r.exitCode), [1, 0])
      assert.match(commands[0].stdout, /sum.test.js/)
      assert.equal(results.filter(r => r.applied).length, 1)
      assert.equal(commands[1].incomplete, false)
      assert.equal(commands[1].tests.passed, 1)
      await progress.getByText('计划 4/4').waitFor()
      await page.getByText(/当前显示上次读取的内容/).waitFor()
      await button('重新打开文件').click()
      await page.getByRole('region', { name: '文件内容' }).getByText(/a \+ b/).waitFor()
      await progress.locator('summary').filter({ hasText: '工具记录' }).click()
      assert.match(await progress.innerText(), /退出码 1[\s\S]+退出码 0/)
      await button('查看命令输出').click()
      const logs = page.getByRole('region', { name: '项目终端' })
      await logs.getByText(/退出码 0/).first().waitFor()
      await logs.getByText(/退出码 1/).first().waitFor()
      await snap('tests')
      await button('查看项目变更').click()
      const changes = page.getByRole('region', { name: '工作台修改' })
      await changes.getByText('src/sum.js', { exact: true }).waitFor()
      assert.doesNotMatch(await changes.innerText(), /草稿.md|README/)
      await git.locator('summary').filter({ hasText: 'src/sum.js' }).click()
      await git.getByText(/^\+\/\/ 用户保留/).waitFor()
      await snap('git')
      await project.verify(repaired)
    })
    await desktop(project, async ({ page, button, snap, bind, undoReply, approvals, inspect }) => {
      await button('选择模型').waitFor()
      await bind()
      const undo = button('撤销 src/sum.js')
      await undo.waitFor()
      await undoReply(0)
      await undo.click()
      await page.getByText(/已取消撤销/).waitFor()
      await project.verify(repaired)
      await undoReply(1)
      await undo.click()
      await page.getByText('已撤销', { exact: true }).first().waitFor()
      await project.verify(original)
      assert.equal((await approvals()).length, 2)
      assert.match((await approvals()).at(-1).detail, /恢复修改前的内容.*src\/sum.js/)
      assert.equal((await inspect()).posts.length, 0)
      await snap('undo')
    }, true)
  })

test('Claude and Gemini enforce read-only, decline and stop, and only undo unchanged files in the chosen task',
  { skip: !win, timeout: 180000 }, async () => {
    const project = await sample()
    const created = join(project.root, 'fix.md')
    await writeFile(join(project.root, 'wait.js'), 'console.log("等待中"); setTimeout(() => {}, 40000)\n')
    await desktop(project, async ({ app, page, button, tab, snap, bind, select, agent, permission, queue, send, inspect,
      answer, dialog, allow, undoReply, approvals, progress }) => {
      await agent()
      await select('Claude Sonnet 5.6')
      await bind()
      await permission.selectOption('read')
      await queue(list, read, diff, { text: '已只读查看加法实现。' })
      await send('看一下加法实现，不要改动。')
      await answer('已只读查看加法实现')
      const readPosts = (await inspect()).posts
      assert.match(JSON.stringify(readPosts.at(-1)), /用户保留的注释/)
      assert.doesNotMatch(JSON.stringify(readPosts), /edit_file|run_command/)
      assert.equal(await permission.inputValue(), '')
      await queue({ text: '没有取得目录授权。' })
      await send('本轮有没有目录权限？')
      await answer('没有取得目录授权')
      assert.doesNotMatch(JSON.stringify((await inspect()).posts.at(-1)), /list_project|用户保留的注释/)

      await permission.selectOption('edit')
      await queue(create, create, { text: '已拒绝，没有写入。' })
      await send('添加说明，等我确认。')
      await dialog.getByText('fix.md', { exact: true }).waitFor()
      await page.keyboard.press('Escape')
      await answer('已拒绝，没有写入')
      assert.equal(existsSync(created), false)
      await snap('declined')
      await permission.selectOption('edit')
      await queue(create)
      await send('再准备一份说明。')
      await dialog.getByRole('button', { name: '停止任务' }).click()
      await progress.getByRole('status').filter({ hasText: '已暂停' }).waitFor()
      assert.equal(existsSync(created), false)
      await tab('终端')
      await permission.selectOption('edit')
      await queue({ name: 'run_command', args: { program: 'node', args: ['wait.js'] } })
      await send('测试启动和取消项目脚本。')
      await allow('node wait.js')
      const logs = page.getByRole('region', { name: '项目终端' })
      await logs.getByText('等待中').waitFor()
      await snap('live')
      await button('停止执行').click()
      await logs.locator('summary').filter({ hasText: '已停止' }).waitFor()
      await snap('stopped')
      await project.verify(original)

      await select('Gemini 4 Neon')
      await tab('变更')
      await permission.selectOption('edit')
      await queue(run, read, edit, create, run, diff, last)
      await send('修复测试并新增一份修复说明。')
      await allow('node --test')
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1024, 700))
      await allow('+exports.sum', 'narrow')
      await allow('fix.md', 'new')
      await allow('node --test')
      await answer(last.text)
      const gemini = (await inspect()).posts.slice(-7)
      assert.ok(gemini.every(p => p.path.endsWith(':streamGenerateContent')))
      assert.match(JSON.stringify(gemini[1].body), /"exitCode":1/)
      assert.match(JSON.stringify(gemini.at(-1).body), /"exitCode":0/)
      assert.equal(await readFile(created, 'utf8'), create.args.replace)
      await project.verify(repaired)
      await button('撤销 src/sum.js').waitFor()
      const batch = button('撤销此轮可撤销项（2）')
      await batch.waitFor()
      assert.equal(await page.locator('[data-wb="chat"]').evaluate(el => el.scrollWidth <= el.clientWidth + 1), true)
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1450, 960))
      await undoReply(0)
      await batch.click()
      await page.getByText(/已取消撤销/).waitFor()
      await project.verify(repaired)
      assert.match((await approvals()).at(-1).detail, /删除新建文件.*fix.md/)
      assert.match((await approvals()).at(-1).detail, /恢复修改前的内容.*src\/sum.js/)
      await page.waitForFunction(() => document.querySelector('[aria-label="工作台修改"]')?.getAttribute('aria-busy') === 'false')
      await appendFile(project.source, '// 稍后人工补充\n')
      await undoReply(1)
      await batch.click()
      const confirmed = (await approvals()).at(-1)
      assert.match(confirmed.detail, /删除新建文件.*fix.md/)
      assert.doesNotMatch(confirmed.detail, /src\/sum.js/)
      assert.match(confirmed.detail, /另有 1 个文件已变化/)
      await page.getByText('已撤销', { exact: true }).first().waitFor()
      await page.getByText('冲突 · 保留现有文件').waitFor()
      assert.equal(await button('撤销 src/sum.js').count(), 0)
      await snap('conflict')
      assert.equal(existsSync(created), false)
      await project.verify(repaired + '// 稍后人工补充\n')
      const count = (await inspect()).posts.length
      await page.locator('[data-wb="new"]').click()
      await bind()
      await page.getByText(/暂无工作台修改/).waitFor()
      await tab('终端')
      await logs.getByText(/还没有命令记录/).waitFor()
      assert.equal((await inspect()).posts.length, count)
    })
  })
