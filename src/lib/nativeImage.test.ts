import {afterEach, expect, it, vi} from 'vitest'
import {canUseImageAccount, sendNativeImage} from './nativeImage'
import type {ApiProfile} from '../types'

const profile = {id:'site',provider:'openai',apiMode:'images',model:'gpt-image-2',baseUrl:'https://vip.aittco.com/v1'} as ApiProfile
const choice = {localId:'task', accountId:'login',signal:new AbortController().signal}
afterEach(()=>vi.unstubAllGlobals())
it('restricts native billing to known gallery models on the site',()=>{
  vi.stubGlobal('window',{workbench:{}})
  expect(canUseImageAccount(profile)).toBe(true)
  for (const change of [{id:'portal-managed'},{provider:'fal'},{apiMode:'responses'},{model:'gemini'},{baseUrl:'https://other.invalid'}]) {
    expect(canUseImageAccount({...profile,...change} as ApiProfile)).toBe(false)
  }
})
it('delivers in-order previews and final PNG without renderer authorization',async()=>{
  const submitImage = vi.fn(async()=>({partial:true,b64:'YQ==',index:0}))
  const nextImage = vi.fn(async()=>({partial:false,b64:'Yg=='}))
  vi.stubGlobal('window',{workbench:{submitImage,nextImage}})
  const preview = vi.fn()
  const form = new FormData()
  form.append('model',profile.model)
  form.append('image[]',new Blob(['1'],{type:'image/png'}),'photo.png')
  const result = await sendNativeImage(choice,form,preview)
  expect(submitImage).toHaveBeenCalledWith({localId:'task',accountId:'login',fields:{model:profile.model},
    files:[{field:'image[]',mime:'image/png',bytes:new Uint8Array([49])}]})
  expect(preview).toHaveBeenCalledWith({image:'data:image/png;base64,YQ==',partialImageIndex:0})
  expect(result.images).toEqual(['data:image/png;base64,Yg=='])
})
it('aborts the active request and does not resubmit or surface raw IPC details',async()=>{
  const controller = new AbortController()
  const cancelImage = vi.fn(async()=>{})
  const submitImage = vi.fn(async()=>{controller.abort();throw Error('private')})
  vi.stubGlobal('window',{workbench:{submitImage,cancelImage}})
  await expect(sendNativeImage({...choice,signal:controller.signal},{model:profile.model})).rejects.toThrow(/核对/)
  expect(cancelImage).toHaveBeenCalledWith('task')
  expect(submitImage).toHaveBeenCalledOnce()
})
