// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect,it,vi } from 'vitest'
import { ProjectDocuments } from './ProjectDocuments'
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
