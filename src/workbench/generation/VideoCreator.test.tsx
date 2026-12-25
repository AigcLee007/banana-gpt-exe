// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { VideoCreator } from './VideoCreator'

vi.mock('../../store', () => ({ useStore: { getState: () => ({ settings: { profiles: [] } }) } }))
vi.mock('../../videoStore', () => ({
  useVideoStore: Object.assign((select: (state: unknown) => unknown) => select({ tasks: [], isGenerating: false }), {
    getState: () => ({ tasks: [], loadTasks: async () => {} }),
  }),
  resolveVideoMode: (mode: string) => mode === 'reference' ? 'ref2v' : 't2v',
}))
afterEach(() => { vi.unstubAllGlobals() })

it('restores safe H3 settings, discards missing media and clears approval upon leaving', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  const root = createRoot(host)
  const creationDraft = vi.fn(async (..._args: string[]) => JSON.stringify({
    prompt: '逆光剪影', params: { resolution: '2k', duration: 30, n: 2, account: 'unsafe' },
    multi: true, hasFiles: true, references: ['private'], approved: true, account: 'unsafe',
  }))
  const h3Account = vi.fn(async () => ({ mask: '1234', accountId: 'account' }))
  vi.stubGlobal('workbench', { creationDraft, h3Account, listProjectAssets: vi.fn() })
  const render = (activePage: boolean) => act(async () => root.render(<VideoCreator owner="a" session="s" task="t" project="p"
    activePage={activePage} onVideo={vi.fn()} onEdit={vi.fn()} onLibrary={vi.fn()} />))
  const button = (name: string) => Array.from(host.querySelectorAll('button')).find(el => el.textContent?.startsWith(name))!
  await render(true)
  expect(host.querySelector('textarea')?.value).toBe('逆光剪影')
  expect(button('生成视频').disabled).toBe(true)
  expect(h3Account).not.toHaveBeenCalled()
  expect(JSON.parse(creationDraft.mock.calls[creationDraft.mock.calls.length - 1][4])).toEqual({
    prompt: '逆光剪影', params: { resolution: '2k', duration: 15, n: 2, aspectRatio: 'auto', audio: true },
    multi: true, hasFiles: true,
  })
  await act(async () => button('改用文生视频').click())
  await act(async () => button('生成视频').click())
  expect(host.textContent).toContain('确认扣费并生成')
  await render(false)
  await render(true)
  expect(host.textContent).not.toContain('确认扣费并生成')
  expect(h3Account).toHaveBeenCalledOnce()
  await act(async () => root.unmount())
})
