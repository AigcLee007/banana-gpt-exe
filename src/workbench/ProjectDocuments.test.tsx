// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect,it,vi } from 'vitest'
import { ProjectDocuments } from './ProjectDocuments'
import { ProjectLibrary } from './ProjectLibrary'
import { unzipSync } from 'fflate'
it('renders documents as inert text and only copies to the chosen destination',async()=>{
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true})
  const doc={ref:'r',name:'plan.md',text:'<img src="secret">',length:18}
  const projectDocuments=vi.fn().mockResolvedValueOnce([doc]).mockResolvedValueOnce(doc)
  vi.stubGlobal('workbench',{projectDocuments})
  const host=document.createElement('div'), root=createRoot(host), append=vi.fn(), create=vi.fn()
  const click=(name:string)=>act(async()=>{Array.from(host.querySelectorAll('button')).find(b=>b.textContent?.includes(name))!.click()})
  try {
    await act(async()=>root.render(<ProjectDocuments session="s" project="p" task="t" append={append} create={create}/>))
    await click('plan.md')
    expect(projectDocuments).toHaveBeenLastCalledWith('s','t','p',{kind:'read',ref:'r'})
    expect(host.querySelector('img')).toBeNull()
    expect(append).not.toHaveBeenCalled()
    await click('加入对话草稿')
    expect(append).toHaveBeenCalledWith('【plan.md】\n'+doc.text)
    await click('作为视频提示词')
    expect(create).toHaveBeenCalledWith('video',doc.text)
    await click('删除副本')
    await click('取消')
    expect(projectDocuments).toHaveBeenCalledTimes(2)
  } finally {act(()=>root.unmount());vi.unstubAllGlobals()}
})

it('builds a single ZIP from only selected project files and persists no file content', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const docs = ['one.md', 'two.md', 'three.md'].map((name, i) => ({ name, ref:`r${i}`, length:2 }))
  const projectDocuments = vi.fn(async (_session, _task, _project, action) => action.kind === 'list' ? docs :
    { ...docs.find(item => item.ref === action.ref), text:'正文' })
  vi.stubGlobal('workbench', { projectDocuments })
  const host = document.createElement('div'), root = createRoot(host)
  const save = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const url = vi.spyOn(URL, 'createObjectURL')
  try {
    await act(async () => root.render(<ProjectLibrary project="p" owner="user">
      <ProjectDocuments session="s" project="p" task="t" append={vi.fn()} create={vi.fn()} />
    </ProjectLibrary>))
    const boxes = host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')
    act(() => { boxes[0].click(); boxes[2].click() })
    expect(projectDocuments).toHaveBeenCalledTimes(1)
    await act(async () => Array.from(host.querySelectorAll('button')).find(b => b.textContent === '下载 ZIP')!.click())
    expect(projectDocuments).toHaveBeenCalledTimes(3)
    expect(save).toHaveBeenCalledOnce()
    const blob = url.mock.calls[0][0] as Blob
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
    expect(Object.keys(files)).toEqual(['1-one.md','2-three.md'])
    expect(new TextDecoder().decode(files['1-one.md'])).toBe('正文')
    expect(localStorage.length).toBe(0)
  } finally {
    act(() => root.unmount())
    save.mockRestore()
    url.mockRestore()
    vi.unstubAllGlobals()
  }
})

it('keeps old labels, applies batch edits atomically and filters uncategorized files', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const key = 'ats:library:v1:["user","p"]'
  const previous = { name:'草案', tags:['a','b','c','d','e','f','g','h'], favorite:true }
  localStorage.setItem(key, JSON.stringify([['doc:r1', previous]]))
  const docs = ['one.md','two.md','three.md'].map((name, i) => ({ name, ref:`r${i}`, length:2 }))
  const projectDocuments = vi.fn().mockResolvedValue(docs)
  vi.stubGlobal('workbench', { projectDocuments })
  const host = document.createElement('div'), root = createRoot(host)
  const click = (name: string) => act(() => Array.from(host.querySelectorAll('button')).find(b => b.textContent === name)!.click())
  const fill = (name: string, value: string) => act(() => {
    const field = host.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value)
    field.dispatchEvent(new Event('input', { bubbles:true }))
  })
  try {
    await act(async () => root.render(<ProjectLibrary project="p" owner="user">
      <ProjectDocuments session="s" project="p" task="t" append={vi.fn()} create={vi.fn()} />
    </ProjectLibrary>))
    const boxes = host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')
    act(() => { boxes[0].click(); boxes[1].click() })
    fill('批量标签', '新标签')
    click('添加标签')
    expect(host.textContent).toContain('未更改任何项')
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual([['doc:r1', previous]])
    fill('批量标签', 'a a')
    click('添加标签')
    click('批量收藏')
    fill('批量分类', '海报')
    click('移入分类')
    const notes = new Map(JSON.parse(localStorage.getItem(key)!))
    expect(notes.get('doc:r1')).toEqual({ ...previous, category:'海报' })
    expect(notes.get('doc:r0')).toEqual({ name:'', tags:['a'], favorite:true, category:'海报' })
    const select = host.querySelector('select')!
    act(() => { select.value = ':'; select.dispatchEvent(new Event('change', { bubbles:true })) })
    expect(host.textContent).toContain('three.md')
    expect(host.textContent).not.toContain('two.md')
    click('移出分类')
    click('批量取消收藏')
    click('移除标签')
    expect(host.textContent).toContain('草案 · two.md')
    expect(new Map(JSON.parse(localStorage.getItem(key)!)).has('doc:r0')).toBe(false)
    expect(projectDocuments).toHaveBeenCalledTimes(1)
  } finally { act(() => root.unmount()); localStorage.removeItem(key); vi.unstubAllGlobals() }
})
