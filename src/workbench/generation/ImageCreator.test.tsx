// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { ImageCreator } from './ImageCreator'
import { createImages, imageAccount } from './imageCreation'

vi.mock('../../store', () => ({ useStore: { getState: () => ({ settings: { profiles: [{ apiKey: 'test-private' }] } }) } }))
vi.mock('./imageCreation', async original => ({
  ...await original<typeof import('./imageCreation')>(), createImages: vi.fn(),
  imageAccount: vi.fn(async () => ({ accountId: 'account', mask: '1234' })),
}))
afterEach(() => { vi.clearAllMocks(); vi.unstubAllGlobals(); localStorage.clear() })
it('requires confirmation for each project, blocks sensitive prompts and never autostarts a handoff', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  const root = createRoot(host)
  const render = (project: string, prompt: string) => act(async () => root.render(
    <ImageCreator project={project} owner="a" session="s" task="t" launch={{ prompt, nonce: prompt }}
      onVideo={vi.fn()} onEdit={vi.fn()} onLibrary={vi.fn()} />))
  const click = (label: string) => act(async () => Array.from(host.querySelectorAll('button')).find(el => el.textContent === label)!.click())
  for (const prompt of ['sk-sensitive1234','test-private']) {
    await render('one', prompt)
    await click('生成图片')
    expect(host.textContent).toContain('疑似密钥')
    expect(imageAccount).not.toHaveBeenCalled()
  }
  await render('one', 'river')
  expect(host.querySelector('textarea')?.value).toBe('river')
  await click('生成图片')
  expect(host.textContent).toContain('1234')
  await render('two', 'river')
  expect(host.textContent).not.toContain('确认生成')
  await click('生成图片')
  expect(createImages).not.toHaveBeenCalled()
  await click('返回修改')
  expect(createImages).not.toHaveBeenCalled()
  await click('生成图片')
  await act(async()=>{
    const confirm=Array.from(host.querySelectorAll('button')).find(el=>el.textContent==='确认生成')!
    confirm.click()
    confirm.click()
  })
  expect(createImages).toHaveBeenCalledOnce()
  expect(vi.mocked(createImages).mock.calls[0][0].project).toBe('two')
  await act(async () => root.unmount())
})

it('restores only whitelisted image parameters and never an account or approval', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  const root = createRoot(host)
  const params = { model: 'gpt-image-2', prompt: '草稿', count: 3, tier: '2K', ratio: '16:9', quality: 'high' }
  const creationDraft = vi.fn(async (..._args: string[]) => JSON.stringify({ ...params, account: 'unsafe', refs: ['private'], approved: true }))
  vi.stubGlobal('workbench', { creationDraft })
  await act(async () => root.render(<ImageCreator project="one" owner="a" session="s" task="t"
    onVideo={vi.fn()} onEdit={vi.fn()} onLibrary={vi.fn()} />))
  expect(host.querySelector('textarea')?.value).toBe('草稿')
  expect(host.textContent).not.toContain('确认生成')
  expect(createImages).not.toHaveBeenCalled()
  expect(imageAccount).not.toHaveBeenCalled()
  expect(JSON.parse(creationDraft.mock.calls[creationDraft.mock.calls.length - 1][4])).toEqual(params)
  await act(async () => root.unmount())
})
