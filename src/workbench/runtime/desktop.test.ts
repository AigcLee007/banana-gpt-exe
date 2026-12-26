import {createRequire} from 'node:module'
import {it,expect} from 'vitest'
const {actionable,validDesktop}=createRequire(import.meta.url)('../../../electron/workbench/tools/desktop.cjs')
it('revokes a grant on changed focus, stale observation, or sensitive targets',()=>{
 const permit={target:'w1',frame:7}
 const live={target:'w1',frame:7,sensitive:false,granted:true}
 expect(actionable(permit,live)).toBe(true)
 for(const change of [{frame:8},{target:'w2'},{granted:false},{sensitive:true},{sensitive:undefined}])
  expect(actionable(permit,{...live,...change})).toBe(false)
})
it('does not accept a window handle, executable, shortcut or custom pointer coordinates from a model',()=>{
 const request={kind:'start',text:'春茶上新',click:true}
 expect(validDesktop(request)).toBe(true)
 for(const patch of [{handle:1},{x:10},{key:'Alt+F4'},{text:'a\tb'},{text:'a\nb'},{text:'sk-abcdefghij'},{text:'a'.repeat(241)},{text:''}]){
   expect(validDesktop({...request,...patch})).toBe(false)
 }
})
