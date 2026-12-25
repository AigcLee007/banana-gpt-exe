// npm run workbench:prepare && npm run build && node --test scripts/workbench/phase-one.integration.mjs
// Native Electron and the pinned Codex child, with only the site replaced.
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { launchOffline } from '../../e2e/workbench/offline.ts'

async function launch(profile) {
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const app = await launchOffline({
    executablePath,
    args: [`--user-data-dir=${profile}`, ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL: '', AITTCO_WORKBENCH: executablePath ? '' : '1',
      AITTCO_WORKBENCH_AGENT_PREVIEW: executablePath ? '' : '1' },
  })
  try {
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].setContentSize(1510, 950)
      const gateway = { posts: [], queue: [], revoked: false, checks: 0, cancelled: 0 }
      Reflect.set(globalThis, 'phaseOne', gateway)
      globalThis.fetch = async (url, init) => {
        if (new Headers(init?.headers).get('Authorization') !== 'Bearer offline-task-only-1234') throw Error('account')
        if (url === 'https://vip.aittco.com/v1/models') {
          const ids = ['gpt-6-astra', 'gpt-6.3-astra', 'claude-sonnet-5-6', 'unknown']
          if (!gateway.revoked) ids.push('gemini-4-neon')
          gateway.checks++
          return Response.json({ data: ids.map(id => ({ id })) })
        }
        if (init.method !== 'POST' || init.body.includes('offline-task-only-1234')) throw Error('unexpected')
        const body = JSON.parse(init.body)
        const route = new URL(url)
        if (route.origin !== 'https://vip.aittco.com') throw Error('unexpected origin')
        gateway.posts.push({ path: route.pathname, body, checks: gateway.checks })
        const frame = gateway.queue.shift()
        if (!frame) throw Error('unexpected post')
        const { name, args, text, hold, revoke } = frame
        if (revoke) gateway.revoked = true
        if (hold) return new Promise((_, reject) => init.signal.addEventListener('abort', () => {
          gateway.cancelled++
          reject(Error('paused'))
        }, { once: true }))
        const id = 'call_' + gateway.posts.length
        const stream = (...frames) => new Response(frames.map(data => `data: ${JSON.stringify(data)}\n\n`).join(''),
          { headers: { 'content-type': 'text/event-stream', 'x-oneapi-request-id': `gateway-${id}` } })
        const usage = { input_tokens: 13, output_tokens: 7 }
        if (frame.truncated && route.pathname === '/v1/messages') return stream(
          { type: 'message_start', message: { role: 'assistant', content: [], usage } },
          { type: 'content_block_start', index: 0, content_block: { type: 'text', text } },
          { type: 'content_block_stop', index: 0 },
          { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id, name: 'calculate', input: {} } },
          { type: 'content_block_delta', index: 1,
            delta: { type: 'input_json_delta', partial_json: '{"operation":"multiply","values":[6,7]}' } },
          { type: 'content_block_stop', index: 1 })
        if (frame.interrupted && route.pathname === '/v1/messages') {
          const events = [
            { type: 'message_start', message: { role: 'assistant', content: [], usage } },
            { type: 'content_block_start', index: 0, content_block: { type: 'text', text } },
          ]
          return new Response(new ReadableStream({ start(controller) {
            controller.enqueue(new TextEncoder().encode(events.map(e => `data: ${JSON.stringify(e)}\n\n`).join('')))
          } }), { headers: { 'content-type': 'text/event-stream' } })
        }
        if (route.pathname === '/v1/messages') return stream(
          { type: 'message_start', message: { role: 'assistant', content: [], usage } },
          { type: 'content_block_start', index: 0, content_block: name ? { type: 'tool_use', id, name, input: {} } : { type: 'text', text } },
          ...(name ? [{ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(args) } }] : []),
          { type: 'content_block_stop', index: 0 },
          { type: 'message_delta', usage, delta: { stop_reason: name ? 'tool_use' : 'end_turn' } },
          { type: 'message_stop' })
        if (route.pathname === '/v1beta/models/gemini-4-neon:streamGenerateContent') return stream({
          candidates: [{ content: { parts: name ? [{ functionCall: { name, args, id }, thoughtSignature: 'opaque-test' }] : [{ text }] }, finishReason: 'STOP' }],
          usageMetadata: { promptTokenCount: 13, totalTokenCount: 20 },
        })
        if (route.pathname === '/v1/responses') return stream({ type: 'response.completed', response: {
          status: 'completed', usage, model: body.model, output: [name
            ? { type: 'function_call', name, arguments: JSON.stringify(args), call_id: id }
            : { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] }],
        } })
        throw Error('unsupported')
      }
    })
    const page = await app.firstWindow()
    page.setDefaultTimeout(15000)
    await page.route(/^https?:/, route => route.abort())
    const button = name => page.getByRole('button', { name, exact: true })
    const picker = page.locator('[data-wb="model"]')
    const editor = page.getByRole('textbox', { name: '任务输入' })
    const grant = page.getByRole('checkbox', { name: /仅本轮允许/ })
    const progress = page.getByRole('region', { name: '本轮执行进度' })
    const select = async name => {
      await picker.click()
      await page.locator('[data-wb="menu"]').getByRole('button', { name, exact: true }).click()
    }
    const agent = async () => {
      await page.locator('[data-wb="mode"]').click()
      await page.locator('[data-wb="menu"]').getByRole('button', { name: '智能体', exact: true }).click()
    }
    const queue = (...steps) => app.evaluate((_, items) => Reflect.get(globalThis, 'phaseOne').queue.push(...items), steps)
    const inspect = () => app.evaluate(() => Reflect.get(globalThis, 'phaseOne'))
    const send = async prompt => { await editor.fill(prompt); await editor.press('Enter') }
    const answer = async text => {
      await page.locator('.ats-text').filter({ hasText: text }).first().waitFor()
      await button('发送消息').waitFor()
    }
    await page.locator('[data-wb="frame"]').waitFor()
    assert.equal(await page.evaluate(() => window.desktopWorkbenchPreview), true)
    assert.equal(await page.evaluate(async () => (await window.desktopUpdater.getState()).status), 'unsupported')
    assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), profile)
    return { app, page, picker, button, grant, editor, agent, inspect, queue, select, send, answer, progress }
  } catch (error) {
    await app.close()
    throw error
  }
}

test('one account, three native agents, compaction, explicit grants, cancellation, restart and handoff', { timeout: 180000 }, async () => {
  const root = resolve('output/playwright')
  await mkdir(root, { recursive: true })
  const out = await mkdtemp(join(root, 'workbench-agent-'))
  console.log('Evidence', out)
  const profile = join(out, 'profile')
  const plan = status => ({ name: 'update_plan', args: { steps: [{ step: '核算春茶礼盒总价', status }] } })
  const calculate = { name: 'calculate', args: { operation: 'multiply', values: [6, 7] } }
  const claude = 'Claude Sonnet 5.6', gemini = 'Gemini 4 Neon', gpt = 'GPT-6.3 Astra'
  const first = await launch(profile)
  try {
    const { page, button, picker, editor, grant, agent, queue, select, inspect, send, answer, progress } = first
    await button('连接本站 API Key').waitFor()
    await page.screenshot({ path: join(out, 'welcome.png') })
    await editor.fill('保存后再选择智能体')
    await editor.press('Enter')
    await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click()
    assert.equal(await editor.inputValue(), '保存后再选择智能体')
    await button('连接本站 API Key').click()
    await page.getByLabel('本站 API Key', { exact: true }).fill('offline-task-only-1234')
    await button('验证并保存').click()
    await page.getByText('网关返回 5 个模型').waitFor()
    await page.getByRole('dialog').getByText(/Claude Sonnet 5.6.*Gemini 4 Neon.*GPT-6.3 Astra/).waitFor()
    await page.screenshot({ path: join(out, 'account.png') })
    await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click()
    await button('填入核算示例').waitFor()
    assert.equal(await button('填入核算示例').isDisabled(), true)
    assert.equal(await editor.inputValue(), '保存后再选择智能体')
    await editor.fill('')
    await button('填入核算示例').click()
    assert.match(await editor.inputValue(), /计划.*6 盒.*7 元/)
    assert.equal((await inspect()).posts.length, 0)
    assert.equal(await grant.count(), 0)
    assert.equal(await page.locator('[data-wb="mode"]').getAttribute('aria-pressed'), 'true')
    await page.screenshot({ path: join(out, 'example.png') })
    await page.getByRole('tab', { name: '素材' }).click()
    await page.getByLabel('导入项目文件').setInputFiles({
      name: 'brief.md', mimeType: 'text/markdown', buffer: Buffer.from('样品采用松绿配色'),
    })
    await page.getByText('brief.md', { exact: true }).first().waitFor()
    await page.locator('[data-wb="mode"]').click()
    await page.locator('[data-wb="menu"]').getByRole('button', { name: '对话', exact: true }).click()
    assert.equal(await page.locator('[data-wb="mode"]').getAttribute('aria-pressed'), 'false')
    await agent()
    await select('GPT-6 Astra')
    await send('仅对话的模型不能默默发送智能体请求')
    assert.equal(await button('发送消息').isDisabled(), true)
    assert.equal((await inspect()).posts.length, 0)
    await picker.click()
    await page.locator('[data-wb="menu"]').getByText('Codex App Server').waitFor()
    await page.screenshot({ path: join(out, 'models.png') })
    await page.locator('[data-wb="menu"]').getByRole('button', { name: claude }).click()
    await grant.check()
    await select(gemini)
    assert.equal(await grant.isChecked(), false)
    await select(claude)
    await grant.check()
    await queue(plan('in_progress'), { name: 'search_documents', args: { query: '配色' } },
      calculate, plan('completed'), { text: '建议以松绿色礼盒呈现，合计 42 元。' })
    await send('请查看资料中的配色，并计算 6 盒春茶每盒 7 元的总价。')
    await answer('建议以松绿色礼盒呈现')
    await progress.locator('summary').filter({ hasText: '工具记录' }).click()
    assert.match(await progress.innerText(), /6 × 7 = 42/)
    assert.match(await progress.innerText(), /100 token/)
    assert.equal(await grant.isChecked(), false)
    await page.screenshot({ path: join(out, 'claude.png') })
    const requests = (await inspect()).posts
    assert.equal(requests.length, 5)
    assert.match(JSON.stringify(requests.at(-1).body.messages), /样品采用松绿配色/)
    assert.match(JSON.stringify(requests[1].body.messages), /tool_result/)
    await select(gemini)
    await queue({ name: 'inspect_text', args: { text: '春茶' } }, { text: '春茶共 2 个字符。' })
    await send('帮我检查春茶两个字的长度。')
    await answer('春茶共 2 个字符')
    const archive = page.locator('.ats-past-run').first()
    await archive.locator('> summary').click()
    assert.match(await archive.innerText(), /Claude 原生工具/)
    assert.equal(await archive.getByRole('button', { name: '继续本轮' }).count(), 0)
    await archive.locator('> summary').click()
    const second = (await inspect()).posts.at(-1)
    assert.match(JSON.stringify(second.body.contents), /建议以松绿色礼盒呈现/)
    assert.match(JSON.stringify(second.body.contents), /functionResponse/)
    assert.doesNotMatch(JSON.stringify(second.body), /search_documents|样品采用松绿配色/)
    await progress.locator('summary').filter({ hasText: '请求明细' }).click()
    const receipts = progress.getByRole('list', { name: '模型请求明细' })
    assert.equal(await receipts.getByRole('listitem').count(), 2)
    assert.match(await receipts.innerText(), /输入 13 · 输出 7 token/)
    assert.doesNotMatch(await receipts.innerText(), /gateway-call_/)
    await page.screenshot({ path: join(out, 'gemini.png') })
    await select(gpt)
    await queue(plan('in_progress'), calculate, plan('completed'), { text: '复核无误，6 盒的总价是 42 元。' })
    await send('再独立复核一下总价。')
    await answer('复核无误')
    await progress.locator('summary').filter({ hasText: '工具记录' }).click()
    const posts = (await inspect()).posts
    const codex = posts.at(-1)
    assert.equal(codex.path, '/v1/responses')
    assert.equal(codex.body.store, false)
    assert.match(JSON.stringify(codex.body.input), /function_call_output/)
    assert.match(JSON.stringify(codex.body.input), /春茶共 2 个字符/)
    assert.doesNotMatch(JSON.stringify(codex.body), /opaque-test|thoughtSignature|search_documents/)
    const digest = createHash('sha256').update('gateway-call_' + posts.length).digest('hex').slice(0, 16)
    assert.ok((await progress.textContent()).includes(digest))
    assert.doesNotMatch(JSON.stringify(codex.body), /gateway-call_/)
    assert.equal(new Set(posts.map(p => p.checks)).size, posts.length)
    assert.match(await progress.innerText(), /Codex App Server/)
    await page.screenshot({ path: join(out, 'codex.png') })
    await first.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1120, 790))
    await page.waitForFunction(() => innerWidth <= 1120)
    assert.equal(await progress.evaluate(node => {
      const { top, bottom } = node.querySelector('header').getBoundingClientRect()
      return top < bottom && node.querySelector('ol').getBoundingClientRect().top >= bottom &&
        node.scrollWidth <= node.clientWidth + 1
    }), true, 'plan must remain below the header at narrower widths')
    await progress.scrollIntoViewIfNeeded()
    await page.screenshot({ path: join(out, 'narrow.png') })
    assert.equal(await page.locator('[data-wb="chat"]').evaluate(el => el.scrollWidth <= el.clientWidth + 1), true)
    await select(gemini)
    await queue({ ...calculate, revoke: true })
    await send('在下一步撤销授权')
    await progress.getByRole('status').filter({ hasText: '已暂停' }).waitFor()
    await page.getByText(/当前账户未授权此文本模型/).waitFor()
    await picker.getByText('选择模型').waitFor()
    assert.equal((await inspect()).posts.length, posts.length + 1)
    await picker.click()
    await page.locator('[data-wb="menu"]').getByRole('button', { name: claude }).waitFor()
    assert.equal(await page.locator('[data-wb="menu"]').getByText(gemini).count(), 0)
    await page.locator('[data-wb="menu"]').getByRole('button', { name: claude }).click()
    await queue({ text: '已完成撤权后的交接。' })
    await button('继续本轮').click()
    await answer('已完成撤权后的交接')
    assert.equal(await page.locator('.ats-turn').count(), 4)
    await queue({ text: '一段长材料。'.repeat(1000) + '交付条款' + '留意。'.repeat(140) +
      '交付代码为春茶十七号' + '一段长材料。'.repeat(1300) })
    await send('保留首轮约束，开始整理一份长材料')
    await answer('一段长材料。')
    await queue(plan('in_progress'), calculate, { hold: true })
    await grant.check()
    await send('请接着复核这份材料里的数字')
    await progress.getByText(/已压缩/).waitFor()
    await progress.getByText(/本次 3 次请求/).waitFor()
    await button('停止生成').click()
    await progress.getByRole('status').filter({ hasText: '已暂停' }).waitFor()
    assert.equal((await inspect()).cancelled, 1)
    assert.equal(await grant.isChecked(), false)
    await editor.fill('稍后再发的草稿')
    await page.screenshot({ path: join(out, 'stop.png') })
  } catch (error) {
    await first.page.screenshot({ path: join(out, 'failure.png') }).catch(() => {})
    throw error
  } finally { await first.app.close() }

  const next = await launch(profile)
  try {
    const { button, page, progress, agent, editor, inspect, select, grant, queue, answer } = next
    await progress.getByRole('status').filter({ hasText: '已暂停' }).waitFor()
    assert.equal(await editor.inputValue(), '稍后再发的草稿')
    await page.locator('.ats-past-run').nth(4).waitFor({ state: 'attached' })
    assert.equal(await page.locator('.ats-past-run').count(), 5)
    assert.equal(await button('继续本轮').isDisabled(), true)
    assert.equal((await inspect()).posts.length, 0)
    await select(gpt)
    await agent()
    assert.equal(await grant.isChecked(), false)
    await queue({ text: '重启后已按原计划复核。' })
    await button('继续本轮').click()
    await answer('重启后已按原计划复核')
    const { posts } = await inspect()
    assert.equal(posts.length, 1)
    await progress.getByText(/本轮累计 4 次请求/).waitFor()
    await progress.getByText('未确认完成').waitFor()
    assert.equal(await progress.locator('[aria-label="模型请求明细"] li').count(), 4)
    assert.match(await progress.textContent(), /未收到响应头/)
    assert.match(JSON.stringify(posts[0].body.input), /已压缩.*6 × 7 = 42/)
    assert.doesNotMatch(JSON.stringify(posts[0].body), /search_documents|稍后再发的草稿/)
    assert.equal(await page.locator('.ats-turn').count(), 6)
    assert.equal(await editor.inputValue(), '稍后再发的草稿')
    await page.screenshot({ path: join(out, 'recovered.png') })
    await select(gemini)
    await queue({ name: 'search_history', args: { query: '交付条款' } },
      { name: 'read_history', args: { turn: 5, role: 'answer', offset: 5900 } },
      { text: '第五轮交付条款注明的代码是春茶十七号。' })
    await next.send('从之前长材料的交付条款里找出代码。')
    await answer('第五轮交付条款注明')
    const lookup = (await inspect()).posts.slice(1)
    assert.equal(lookup.length, 3)
    assert.doesNotMatch(JSON.stringify(lookup.slice(0, 2)), /春茶十七号/)
    const result = body => body.contents.at(-1).parts[0].functionResponse.response
    assert.deepEqual(result(lookup[1].body).matches.map(({ turn, role, offset }) => ({ turn, role, offset })),
      [{ turn: 5, role: 'answer', offset: 5900 }])
    assert.match(result(lookup[2].body).text, /交付代码为春茶十七号/)
    assert.equal(result(lookup[2].body).next, 9900)
    assert.doesNotMatch(JSON.stringify(lookup), /稍后再发的草稿|样品采用松绿配色|read_document/)
    await progress.locator('summary').filter({ hasText: '工具记录' }).click()
    assert.match(await progress.innerText(), /阅读历史.*第 5 轮回复/)
    await page.screenshot({ path: join(out, 'history.png') })
    await select(claude)
    await queue({ truncated: true, text: '已读到礼盒单价。' })
    await next.send('试算当前礼盒成本')
    await progress.getByRole('status').filter({ hasText: '已暂停' }).waitFor()
    await page.locator('.ats-turn > small').filter({ hasText: '未完整返回' }).waitFor()
    await page.locator('.ats-text').filter({ hasText: '已读到礼盒单价' }).waitFor()
    assert.equal(await progress.getByText(/工具记录/).count(), 0)
    assert.equal((await inspect()).posts.length, 5)
    await page.screenshot({ path: join(out, 'incomplete.png') })
    await queue({ hold: true })
    await button('继续本轮').click()
    await progress.getByText(/本轮累计 2 次请求/).waitFor()
    await page.locator('.ats-project').hover()
    await button('在本地工作区新建任务').click()
    await page.locator('.ats-pages').getByText(/请查看资料中的配色/).click()
    await page.locator('.ats-turn > small').filter({ hasText: '切换任务后已暂停' }).waitFor()
    await progress.getByRole('status').filter({ hasText: '已暂停' }).waitFor()
    assert.equal((await inspect()).posts.length, 6)
    assert.equal((await inspect()).cancelled, 1)
    await page.screenshot({ path: join(out, 'switched.png') })
  } catch (error) {
    await next.page.screenshot({ path: join(out, 'failure.png') }).catch(() => {})
    throw error
  } finally { await next.app.close() }
})

test('abrupt app exit before the renderer saves a delta preserves the plan without duplicate sends', { timeout: 150000 }, async () => {
  const root = resolve('output/playwright')
  await mkdir(root, { recursive: true })
  const out = await mkdtemp(join(root, 'workbench-interruption-'))
  console.log('Interruption evidence', out)
  const profile = join(out, 'profile')
  const first = await launch(profile)
  let stopped = false
  try {
    await first.queue({ name: 'update_plan', args: { steps: [{ step: '核验交接结果', status: 'in_progress' }] } },
      { text: '已核对前两项，仍需确认交期。', interrupted: true })
    // Exercise the real preload bridge. The renderer deliberately never
    // acknowledges the first delta or writes it to the conversation.
    const firstDelta = await first.page.evaluate(async () => {
      const api = window.workbench
      await api.connect('offline-task-only-1234')
      const { session } = await api.openWorkspace()
      await api.saveWorkspace(session, {
        active: 'handoff', projects: [{ id: 'local', name: '交接验证' }],
        tasks: [{ id: 'handoff', project: 'local', draft: '另一个未发送的想法', turns: [
          { prompt: '核对交接安排', status: 'running', error: '', answer: '' },
        ] }],
      })
      const { accountId } = await api.textOptions(session)
      return new Promise((resolve, reject) => {
        api.submitTask({ session, task: 'handoff', project: 'local', localId: 'offline-handoff',
          accountId, model: 'claude-sonnet-5-6', mode: 'general', turn: 1, documents: true, resume: null },
        text => resolve(text), () => {}).catch(reject)
      })
    })
    assert.equal(firstDelta, '已核对前两项，仍需确认交期。')
    assert.equal((await first.inspect()).posts.length, 2)
    // On Windows a source launch can have a separate Node CLI wrapper.
    // Use only the isolated Electron main process belonging to this profile.
    const main = await first.app.evaluate(({ app }) => ({
      profile: app.getPath('userData'), pid: process.pid, type: process.type,
    }))
    assert.equal(main.profile, profile)
    assert.equal(main.type, 'browser')
    const exited = first.app.waitForEvent('close')
    stopped = process.kill(main.pid, 'SIGKILL')
    await exited
  } finally { if (!stopped) await first.app.close() }

  for (let restart = 0; restart < 2; restart++) {
    const { app, page, editor, inspect, progress, button, select, agent, grant, answer, queue } = await launch(profile)
    try {
      await progress.getByRole('status').filter({ hasText: '已暂停' }).waitFor()
      await page.locator('.ats-text').filter({ hasText: '仍需确认交期' }).waitFor()
      assert.equal(await page.locator('.ats-turn').count(), 1)
      assert.equal(await editor.inputValue(), '另一个未发送的想法')
      assert.equal(await button('继续本轮').isDisabled(), true)
      assert.equal((await inspect()).posts.length, 0)
      assert.match(await progress.innerText(), /核验交接结果/)
      if (!restart) {
        await page.screenshot({ path: join(out, 'restart.png') })
        continue
      }
      await select('Gemini 4 Neon')
      await agent()
      assert.equal(await grant.isChecked(), false)
      await queue({ text: '还需提供具体的交期。' })
      await button('继续本轮').click()
      await answer('还需提供具体的交期')
      const { posts } = await inspect()
      assert.equal(posts.length, 1)
      assert.match(JSON.stringify(posts[0].body), /仍需确认交期/)
      assert.doesNotMatch(JSON.stringify(posts[0].body), /另一个未发送|read_document|search_documents/)
      await progress.getByText('本轮累计 3 次请求', { exact: false }).waitFor()
      await page.screenshot({ path: join(out, 'continued.png') })
    } finally { await app.close() }
  }
})
