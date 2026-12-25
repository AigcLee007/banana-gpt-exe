import { expect,it,vi } from 'vitest'
import { ImageQueue } from './queue'
const job = {prompt:'日出',model:'gpt-image-2',count:1,bytes:10,error:vi.fn()}
it('executes confirmed jobs once in order, holds on error and discards cancelled items',async()=>{
  const queue = new ImageQueue()
  let fail!:()=>void
  const run=vi.fn(async()=>{})
  queue.add({...job,execute:()=>new Promise((_,reject)=>{fail=()=>reject(Error())})})
  queue.add({...job,execute:run})
  queue.add({...job,execute:run})
  queue.cancel(queue.read().rows[2].id)
  fail()
  await vi.waitFor(()=>expect(queue.read().paused).toBe(true))
  expect(run).not.toHaveBeenCalled()
  queue.pause(false)
  await vi.waitFor(()=>expect(queue.read().rows).toEqual([]))
  expect(run).toHaveBeenCalledTimes(1)
})
it('limits memory and revokes all pending work on scope change',()=>{
  const queue=new ImageQueue()
  const execute=vi.fn(async()=>{})
  queue.pause(true)
  expect(queue.add({...job,execute,bytes:200*1024**2})).toBe(false)
  for(let i=0;i<8;i++) expect(queue.add({...job,execute})).toBe(true)
  expect(queue.add({...job,execute})).toBe(false)
  queue.clear()
  queue.pause(false)
  expect(execute).not.toHaveBeenCalled()
})
