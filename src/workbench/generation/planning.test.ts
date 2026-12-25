import {it,expect} from 'vitest'
import {localPlan,parseSteps} from './planning'
it('keeps a video dependent on the previous image and strips model-controlled identity',()=>{
  const plan=localPlan('海报转视频')
  expect(plan.steps[1].source).toBe(plan.steps[0].id)
  const steps=parseSteps('[{"tool":"image","prompt":"月色"},{"tool":"video","prompt":"月升","source":1}]')
  expect(steps[1].source).toBe(steps[0].id)
})
it.each(['[]','[{"tool":"file","prompt":"a"}]','[{"tool":"video","prompt":"a","source":1}]','[{"tool":"image","prompt":"a","approved":true}]','[{"tool":"image","prompt":"a","id":"other"}]'])('rejects non-executable or overprivileged plans %s',raw=>expect(()=>parseSteps(raw)).toThrow())
it('extracts quantities without allowing the planner to authorize additional requests',()=>{
 const {steps}=localPlan('先做三张海报，再做6秒视频')
 expect(steps[0].count).toBe(3)
 expect(steps[1].seconds).toBe(6)
 for(const extra of [{count:5},{count:1.1},{seconds:6},{approved:true}]) expect(()=>parseSteps(JSON.stringify([{tool:'image',prompt:'春茶',...extra}]))).toThrow()
})
