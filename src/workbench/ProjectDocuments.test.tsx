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
