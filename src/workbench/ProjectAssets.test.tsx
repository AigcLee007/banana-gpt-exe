// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { readProjectOriginal } from './media/original'
import { dbTransaction } from '../lib/db'
import { ProjectDocuments } from './ProjectDocuments'
import { ProjectAssets } from './ProjectAssets'
import { ProjectLibrary } from './ProjectLibrary'
import { restoreAssetMetadata } from './media/history'

vi.mock('./media/original', () => ({ readProjectOriginal: vi.fn() }))
vi.mock('../lib/db', () => ({ dbTransaction: vi.fn() }))
vi.mock('./media/history', () => ({ restoreAssetMetadata: vi.fn() }))
const link = { projectId: 'p', assetId: 'private-id', storage: 'media', storageId: 'source' } as const
const item = { ...link, width: 320, height: 180, mime: 'video/mp4', durationMs: 1250, coverId: null }
const list = vi.fn()
function setup() {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.stubGlobal('workbench', { listProjectAssets: list })
  const host = document.createElement('div')
  const root = createRoot(host)
  const render = (task: string) => act(async () => root.render(<ProjectAssets key={task} session="s" task={task} projectId="p" />))
  const click = (text: string) => act(async () => Array.from(host.querySelectorAll('button')).find(b => b.textContent === text)!.click())
  return { host, render, click, root }
}
afterEach(() => { vi.unstubAllGlobals(); vi.resetAllMocks() })

it('searches later groups, verifies originals on their source group and isolates saved favorites', async () => {
  const { host, click, root } = setup()
  const first = { ...link, assetId: 'first', storageId: 'first' }
  list.mockImplementation(async (_session, _task, group) => group === 0
    ? { items: [first], more: true } : { items: [link], more: false })
  vi.mocked(restoreAssetMetadata).mockImplementation(async row => ({ ...item, ...row, width: row === first ? 640 : 320 }))
  vi.mocked(readProjectOriginal).mockImplementation(async (_row, check) => { await check(); return null })
  const render = (owner: string) => act(async () => root.render(<ProjectLibrary project="p" owner={owner}>
    <ProjectAssets session="s" task="t" projectId="p" />
  </ProjectLibrary>))
  const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(250) })
  vi.useFakeTimers()
  try {
    await render('alice')
    await click('下一组素材')
    await click('收藏')
    await render('bob')
    await click('只看收藏')
    await settle()
    expect(host.querySelector('figure')).toBeNull()
    await render('alice')
    await click('只看收藏')
    await settle()
    expect(host.textContent).toContain('320 × 180')
    expect(host.textContent).not.toContain('640 × 180')
    await click('预览视频')
    expect(list).toHaveBeenLastCalledWith('s', 't', 1)
    const save = vi.spyOn(HTMLAnchorElement.prototype, 'click')
    await act(async () => host.querySelector<HTMLInputElement>('input[type=checkbox]')!.click())
    await click('下载 ZIP')
    expect(host.textContent).toContain('下载未完成')
    expect(save).not.toHaveBeenCalled()
    save.mockRestore()
  } finally {
    act(() => root.unmount())
    vi.useRealTimers()
    localStorage.clear()
  }
})

it('retries a failed page and keeps available assets when a local record is missing', async () => {
  const { host, render, click, root } = setup()
  list.mockRejectedValueOnce(Error('private-id')).mockResolvedValueOnce({ items: [link, link], more: true })
    .mockResolvedValueOnce({ items: [], more: false })
  vi.mocked(restoreAssetMetadata).mockRejectedValueOnce(Error()).mockResolvedValueOnce(item)
  await render('t')
  expect(host.textContent).toContain('读取失败')
  await click('刷新素材')
  expect(host.textContent).toContain('1 项素材暂不可用')
  expect(host.textContent).toContain('请核对本机库后刷新，项目引用仍保留')
  expect(host.textContent).toContain('视频 · 320 × 180 · 1.25 秒')
  expect(host.textContent).not.toContain('private-id')
  await click('下一组素材')
  expect(list).toHaveBeenLastCalledWith('s', 't', 1)
  expect(host.textContent).toContain('上一组素材')
  expect(host.querySelector('figure')).toBeNull()
  act(() => root.unmount())
})

it('cancels an unfinished local read on task change', async () => {
  const { host, render, root } = setup()
  list.mockResolvedValueOnce({ items: [link, link], more: false }).mockResolvedValueOnce({ items: [], more: false })
  let finish!: () => void
  vi.mocked(restoreAssetMetadata).mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(item) }))
  await render('old')
  await render('new')
  await act(async () => finish())
  expect(vi.mocked(restoreAssetMetadata).mock.calls[0][2].aborted).toBe(true)
  expect(restoreAssetMetadata).toHaveBeenCalledTimes(1)
  expect(host.textContent).toContain('当前项目暂无绑定素材')
  act(() => root.unmount())
})

it('releases local poster URLs when the panel unmounts', async () => {
  const { host, render, root } = setup()
  const revoke = vi.spyOn(URL, 'revokeObjectURL')
  list.mockResolvedValueOnce({ items: [link], more: false })
  vi.mocked(restoreAssetMetadata).mockResolvedValueOnce({ ...item, preview: new Blob(['poster'], { type: 'image/png' }) })
  await render('t')
  const src = host.querySelector('img')!.src
  expect(src).toMatch(/^blob:/)
  act(() => root.unmount())
  expect(revoke).toHaveBeenCalledWith(src)
  revoke.mockRestore()
})

it('checks all project pages, counts missing items once and skips duplicate or foreign bindings', async () => {
  const { host, render, click, root } = setup()
  const missing = { ...link, assetId: 'missing', storageId: 'missing' }
  list.mockImplementation(async (_session, _task, index) => index === 0 ? { items: [link], more: true } :
    { items: [link, missing, { ...link, projectId: 'other', assetId: 'other' }], more: false })
  vi.mocked(restoreAssetMetadata).mockImplementation(async row => row.storageId === 'missing' ? null : item)
  await render('t')
  await click('检查全部素材')
  expect(host.textContent).toContain('已检查 2 项，1 项暂不可用')
  expect(list).toHaveBeenCalledWith('s', 't', 1)
  expect(vi.mocked(restoreAssetMetadata).mock.calls.every(([row]) => row.projectId === 'p')).toBe(true)
  expect(host.textContent).not.toContain('private-id')
  act(() => root.unmount())
})

it('stops the current check without starting another group', async () => {
  const { host, render, click, root } = setup()
  list.mockResolvedValue({ items: [link], more: true })
  let finish!: () => void
  vi.mocked(restoreAssetMetadata).mockResolvedValueOnce(item).mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(item) }))
  await render('t')
  await click('检查全部素材')
  await click('停止检查')
  await act(async () => finish())
  expect(vi.mocked(restoreAssetMetadata).mock.calls[1][2].aborted).toBe(true)
  expect(host.textContent).toContain('已停止')
  expect(list).not.toHaveBeenCalledWith('s', 't', 1)
  act(() => root.unmount())
})

it('refreshes the current picker page, counts failed previews and can return to page one', async () => {
  const { host, render, click, root } = setup()
  list.mockResolvedValue({ items: [], more: false })
  const preview = vi.fn().mockResolvedValue(null).mockRejectedValueOnce(Error('private-id'))
  Object.assign(window.workbench!, { previewLocalAsset: preview, bindProjectAsset: vi.fn() })
  vi.mocked(dbTransaction).mockResolvedValueOnce(['a', 'b', 'c', 'd', 'e', 'f', 'g'])
    .mockResolvedValueOnce(['g']).mockResolvedValueOnce([]).mockResolvedValueOnce([])
  await render('t')
  await click('从本机添加')
  expect(host.textContent).toContain('本组跳过 6 项')
  expect(host.textContent).not.toContain('private-id')
  await click('下一组')
  expect(host.textContent).toContain('第 2 组')
  await click('刷新本组')
  expect(host.textContent).toContain('第 2 组 · 可添加 0 项')
  await click('上一组')
  expect(host.textContent).toContain('第 1 组')
  act(() => root.unmount())
})

it('filters only the loaded page and keeps paging accessible on an empty match', async () => {
  const { host, render, click, root } = setup()
  list.mockResolvedValue({ items: [link], more: true })
  vi.mocked(restoreAssetMetadata).mockResolvedValue(item)
  await render('t')
  await click('只看图片 · 0')
  expect(host.textContent).toContain('本组没有匹配的素材')
  expect(host.querySelector('figure')).toBeNull()
  await click('下一组素材')
  expect(host.textContent).toContain('本组没有匹配的素材')
  await click('只看视频 · 1')
  expect(host.textContent).toContain('预览视频')
  expect(list).toHaveBeenCalledTimes(2)
  act(() => root.unmount())
})

it('downloads only on request and refuses a stale preview after losing the binding', async () => {
  const { host, render, click, root } = setup()
  const save = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  list.mockResolvedValue({ items: [link], more: false })
  vi.mocked(restoreAssetMetadata).mockResolvedValue({ ...item, storage: 'images', mime: 'image/png' })
  vi.mocked(readProjectOriginal).mockResolvedValue('data:image/png;base64,AA==')
  await render('t')
  await click('查看原图')
  expect(save).not.toHaveBeenCalled()
  await click('下载原件')
  expect(save).toHaveBeenCalledTimes(1)
  expect(save.mock.instances[0]).toHaveProperty('download', '项目素材-320x180.png')
  vi.mocked(readProjectOriginal).mockResolvedValueOnce(null)
  await click('下载原件')
  expect(save).toHaveBeenCalledTimes(1)
  expect(host.textContent).toContain('原件暂不可用')
  save.mockRestore()
  act(() => root.unmount())
})

it('combines selected text with a verified image only while the original remains available', async () => {
  const { host, click, root } = setup()
  const doc = { ref:'doc', name:'test.txt', text:'晨光', length:2 }
  const create = vi.fn()
  vi.stubGlobal('workbench', { listProjectAssets:list, projectDocuments:vi.fn().mockResolvedValueOnce([doc]).mockResolvedValue(doc) })
  list.mockResolvedValue({ items:[{ ...link, storage:'images' }], more:false })
  vi.mocked(restoreAssetMetadata).mockResolvedValue({ ...item, storage:'images', mime:'image/png' })
  vi.mocked(readProjectOriginal).mockResolvedValueOnce(null).mockResolvedValue('data:image/png;base64,iVBORw0KGgoAAAAA')
  const close = vi.fn()
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width:320, height:180, close }))
  try {
    await act(async () => root.render(<ProjectLibrary project="p" owner="user">
      <ProjectDocuments session="s" project="p" task="t" append={vi.fn()} create={create} />
      <ProjectAssets session="s" task="t" projectId="p" />
    </ProjectLibrary>))
    act(() => host.querySelectorAll<HTMLInputElement>('input[type=checkbox]').forEach(box => box.click()))
    await click('组合为图片提示词与参考图')
    expect(create).not.toHaveBeenCalled()
    expect(host.textContent).toContain('无法组合')
    await click('组合为视频提示词与首帧')
    expect(create).toHaveBeenCalledWith('video','晨光',expect.objectContaining({ type:'image/png' }))
    expect(close).toHaveBeenCalledOnce()
  } finally { act(() => root.unmount()) }
})
