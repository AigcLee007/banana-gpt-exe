import assert from 'node:assert/strict'
import { launchOffline } from '../../e2e/workbench/offline.ts'

export async function launch(profile) {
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
        if (args?.version === '$recent') {
          // Answer an edit with the version the actual tool just returned.
          const block = body.messages?.at(-1)?.content?.[0]
          const result = block?.type === 'tool_result' ? JSON.parse(block.content) :
            body.contents?.at(-1)?.parts?.[0]?.functionResponse?.response ??
            JSON.parse(body.input?.at(-1)?.output || 'null')
          if (result?.path !== args.path || !result.version) throw Error('missing file read')
          args.version = result.version
        }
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
