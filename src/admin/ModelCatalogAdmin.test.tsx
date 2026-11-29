// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import defaults from '../lib/imageModelCatalog.json'
import ModelCatalogAdmin from './ModelCatalogAdmin'

let root: Root
let container: HTMLDivElement
let state: { draft: typeof defaults; published: typeof defaults; draftVersion: number; publishedRevision: number; history: { revision: number; at: string }[] }
let requests: { path: string; init: RequestInit }[]
let conflict = false
function button(text: string) { return [...container.querySelectorAll('button')].find(item => item.textContent === text)! }
async function click(element: HTMLElement) { await act(async () => element.click()) }
async function input(label: string, value: string) {
  const element = container.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(element, value); element.dispatchEvent(new Event('input', { bubbles: true })) })
}
async function render() { await act(async () => root.render(<ModelCatalogAdmin />)) }
beforeEach(() => {
  ;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement('div'); document.body.append(container); root = createRoot(container)
  state = { draft: structuredClone(defaults), published: structuredClone(defaults), draftVersion: 1, publishedRevision: 1, history: [{ revision: 1, at: '2026-11-28T00:00:00Z' }] }
  requests = []; conflict = false
  window.history.replaceState(null, '', '/model-admin/')
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('/model-admin-api/', ''); requests.push({ path, init })
    let body: unknown = state; let status = 200
    if (path === 'session') body = { authenticated: true, configured: true, csrfToken: 'csrf-test' }
    if (path === 'login' || path === 'setup') body = { authenticated: true, configured: true, csrfToken: 'csrf-test' }
    if (path === 'draft') {
      if (conflict) { status = 409; body = { error: 'Draft version conflict' } }
      else { const payload = JSON.parse(init.body as string); state = { ...state, draft: payload.catalog, draftVersion: state.draftVersion + 1 }; body = state }
    }
    if (path === 'publish') { state = { ...state, published: structuredClone(state.draft), publishedRevision: state.publishedRevision + 1 }; body = state }
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  }))
})
afterEach(() => { act(() => root.unmount()); container.remove(); vi.unstubAllGlobals() })

describe('model catalog administration', () => {
  it('logs in with a password and sends same-origin credentials', async () => {
    vi.mocked(fetch).mockImplementationOnce(async () => new Response(JSON.stringify({ authenticated: false, configured: true })))
    await render(); await input('管理员密码', 'secret-password'); await click(button('登录'))
    expect(container.textContent).toContain('目录编辑')
    const request = requests.find(item => item.path === 'login')!
    expect(JSON.parse(request.init.body as string)).toEqual({ password: 'secret-password' })
    expect(request.init.credentials).toBe('same-origin')
  })

  it('removes setup tokens from the URL and requires matching passwords', async () => {
    window.history.replaceState(null, '', '/model-admin/#token=one-time-secret')
    vi.mocked(fetch).mockImplementationOnce(async () => new Response(JSON.stringify({ authenticated: false, configured: false })))
    await render(); expect(window.location.hash).toBe('')
    await input('管理员密码', 'a-long-password'); await input('确认密码', 'different')
    await click(button('设置管理员密码'))
    expect(container.textContent).toContain('两次密码不一致')
    expect(requests.some(item => item.path === 'setup')).toBe(false)
    await input('确认密码', 'a-long-password'); await click(button('设置管理员密码'))
    expect(JSON.parse(requests.find(item => item.path === 'setup')!.init.body as string)).toEqual({ token: 'one-time-secret', password: 'a-long-password' })
  })

  it('saves display edits with the draft version and requires preview after each edit', async () => {
    await render(); expect(button('发布目录').disabled).toBe(true)
    await input(`分组名称 ${defaults.families[0].id}`, '新的分组名称')
    expect(container.textContent).toContain('未保存')
    await click(button('保存草稿'))
    const request = requests.find(item => item.path === 'draft')!
    expect(JSON.parse(request.init.body as string).draftVersion).toBe(1)
    expect(JSON.parse(request.init.body as string).catalog.families[0].label).toBe('新的分组名称')
    expect(new Headers(request.init.headers).get('X-Model-Catalog-CSRF')).toBe('csrf-test')
    expect(button('发布目录').disabled).toBe(true)
    await click(button('预览已保存草稿')); expect(button('发布目录').disabled).toBe(false)
    expect(document.activeElement?.getAttribute('aria-labelledby')).toBe('mca-preview-heading')
    await input(`分组名称 ${defaults.families[0].id}`, '再次修改')
    expect(button('发布目录').disabled).toBe(true)
  })

  it('filters previews by mode and publishes only the previewed saved version', async () => {
    await render()
    const first = defaults.families[0]
    await click(container.querySelector<HTMLInputElement>(`[aria-label="分组 ${first.id} 画廊可见"]`)!)
    await click(button('保存草稿')); await click(button('预览已保存草稿'))
    const preview = container.querySelector('[data-catalog-preview]')!
    expect(preview.querySelector(`[data-preview-family="${first.id}"]`)).toBeNull()
    await click(button('Agent 预览'))
    expect(preview.querySelector(`[data-preview-family="${first.id}"]`)).not.toBeNull()
    await click(button('发布目录'))
    expect(JSON.parse(requests.find(item => item.path === 'publish')!.init.body as string)).toEqual({ draftVersion: 2 })
    expect(container.textContent).toContain('目录已发布')
  })

  it('previews saved labels with shared capability cards and independent details in both modes', async () => {
    await render()
    const model = 'seedream-v5.5'
    await input(`线路名称 ${model}`, '官转自定义名称')
    await click(button('保存草稿')); await click(button('预览已保存草稿'))
    for (const mode of ['画廊', 'Agent']) {
      await click(button(`${mode} 预览`))
      const card = container.querySelector(`[data-catalog-preview] [data-image-line-card="${model}"]`)!
      expect(card.textContent).toContain('官转自定义名称')
      expect(card.textContent).toContain('6.2 💎/图')
      expect(card.textContent).toContain('参考图 0.6 💎/张')
      expect(card.textContent).toContain('最多10张参考图')
      expect(card.querySelector('[role="radio"]')).toBeNull()
      await click(card.querySelector<HTMLButtonElement>('[data-line-details]')!)
      const detail = container.querySelector('[data-catalog-preview] [data-line-detail-page="seedream-v5.5"]')!
      expect(detail.textContent).toContain('1.5K：5')
      const family = detail.closest('[data-preview-family]')!
      await click(family.querySelector<HTMLButtonElement>('[data-return-lines]')!)
      expect(family.querySelector('[data-image-line-card="seedream-v5.5"]')).not.toBeNull()
      expect(requests.some(request => /generations|edits/.test(request.path))).toBe(false)
    }
  })

  it('keeps local edits after conflicts and offers an explicit latest-state reload', async () => {
    await render(); await input(`分组名称 ${defaults.families[0].id}`, '保留本地修改'); conflict = true
    await click(button('保存草稿'))
    expect(container.textContent).toContain('版本冲突')
    expect(container.querySelector<HTMLInputElement>(`[aria-label="分组名称 ${defaults.families[0].id}"]`)!.value).toBe('保留本地修改')
    expect(button('载入服务器最新版本')).toBeTruthy()
    expect(button('发布目录').disabled).toBe(true)
  })

  it('shows a useful backend-unavailable message without revealing raw HTML', async () => {
    vi.mocked(fetch).mockImplementationOnce(async () => new Response('<html>wrong server</html>', { status: 404 }))
    await render(); expect(container.textContent).toContain('管理服务暂时无法连接')
    expect(container.textContent).not.toContain('<html>')
    expect(button('重试连接')).toBeTruthy()
  })

  it('reorders families and lines while retaining model IDs and line metadata', async () => {
    await render()
    const first = defaults.families[0]
    await click(container.querySelector<HTMLButtonElement>(`[aria-label="分组 ${first.id} 下移"]`)!)
    expect(container.querySelector('[data-family-id]')!.getAttribute('data-family-id')).toBe(defaults.families[1].id)
    await click(container.querySelector<HTMLButtonElement>(`[aria-label="线路 ${first.lines[0].model} 下移"]`)!)
    const family = container.querySelector(`[data-family-id="${first.id}"]`)!
    expect(family.querySelector('[data-line-model]')!.getAttribute('data-line-model')).toBe(first.lines[1].model)
    await input(`线路名称 ${first.lines[0].model}`, '新的线路名称')
    await input(`线路简称 ${first.lines[0].model}`, '新简称')
    await click(button('保存草稿'))
    const saved = JSON.parse(requests.find(item => item.path === 'draft')!.init.body as string).catalog
    expect(saved.families[1].lines[1]).toMatchObject({ model: first.lines[0].model, label: '新的线路名称', shortLabel: '新简称' })
    expect(container.querySelector(`input[value="${first.lines[0].model}"]`)).toBeNull()
    expect(family.textContent).toContain('💎')
  })

  it('requires a concrete historical revision for rollback and sends the published lock', async () => {
    state = { ...state, publishedRevision: 3, history: [{ revision: 3, at: '2026-11-28T03:00:00Z' }, { revision: 2, at: '2026-11-28T02:00:00Z' }, { revision: 1, at: '2026-11-28T01:00:00Z' }] }
    await render(); expect(button('回滚发布为新版本').disabled).toBe(true)
    const select = container.querySelector<HTMLSelectElement>('[aria-label="选择回滚版本"]')!
    await act(async () => { select.value = '2'; select.dispatchEvent(new Event('change', { bubbles: true })) })
    await click(button('将 r2 回滚发布为新版本'))
    expect(JSON.parse(requests.find(item => item.path === 'rollback')!.init.body as string)).toEqual({ revision: 2, expectedPublishedRevision: 3 })
    expect(container.textContent).toContain('已将 r2 回滚发布为新版本')
  })

  it('blocks invalid visibility and protects local edits before a conflict reload', async () => {
    await render()
    for (const checkbox of container.querySelectorAll<HTMLInputElement>('[aria-label^="分组 "][aria-label$=" 画廊可见"]')) await click(checkbox)
    expect(button('保存草稿').disabled).toBe(true)
    expect(container.textContent).toContain('各需至少一条可见线路')
    await click(container.querySelector<HTMLInputElement>(`[aria-label="分组 ${defaults.families[0].id} 画廊可见"]`)!)
    conflict = true; await click(button('保存草稿')); await click(button('载入服务器最新版本'))
    expect(requests.filter(item => item.path === 'state')).toHaveLength(1)
    expect(button('丢弃修改并载入最新版本')).toBeTruthy()
    await click(button('丢弃修改并载入最新版本'))
    expect(requests.filter(item => item.path === 'state')).toHaveLength(2)
    expect(container.textContent).toContain('已载入服务器最新版本')
  })

  it('explains why Fast alone cannot be the only visible line for a scope', async () => {
    await render()
    for (const checkbox of container.querySelectorAll<HTMLInputElement>('[aria-label^="线路 "][aria-label$=" 画廊可见"]')) {
      if (!checkbox.getAttribute('aria-label')!.includes('Midjourney-v8.2-Fast')) await click(checkbox)
    }
    expect(button('保存草稿').disabled).toBe(true)
    expect(container.textContent).toContain('原有线路')
    expect(container.textContent).toContain('旧版已安装客户端')
  })
})
