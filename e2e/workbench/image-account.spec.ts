import { _electron, expect, test } from '@playwright/test'

for (const [model,path] of [
  ['gpt-image-2','/v1/images/generations'],
  ['gemini-3-pro-image-preview','/v1beta/models/gemini-3-pro-image-preview:generateContent'],
  ['nano-banana-2.1-L','/v1beta/models/gemini-nano-banana-2.1:generateContent'],
  ['gemini-nano-banana-3-offical','/nano-banana/v1beta/models/gemini-nano-banana-3-offical:generateContent'],
  ['gemini-nano-banana-3','/routek-banana3/v1beta/models/gemini-nano-banana-3:generateContent'],
] as const) test('gallery sends one native generation with the reselected account and no legacy key '+model, async ({}, info) => {
  const gemini = model !== 'gpt-image-2'
  const generate = 'POST '+path+' 2222'
  const edit = gemini ? generate : 'POST /v1/images/edits 2222'
  test.setTimeout(90000)
  const executablePath = process.env.WORKBENCH_PACKED_EXE
  const app = await _electron.launch({
    executablePath,
    args: ['--user-data-dir=' + info.outputPath('profile'), ...(executablePath ? [] : ['.'])],
    env: { ...process.env, VITE_DEV_SERVER_URL:'', AITTCO_WORKBENCH:'1' },
  })
  try {
    await app.evaluate((_,selected) => {
      const calls:string[] = []
      Object.assign(globalThis,{imageCalls:calls})
      globalThis.fetch = async (url,init) => {
        const path = new URL(String(url)).pathname
        const auth = new Headers(init?.headers).get('authorization')
        calls.push(init?.method+' '+path+' '+auth?.slice(-4))
        if (path === '/v1/models') return Response.json({data:[{id:selected.model}]})
        if (selected.gemini && path === selected.path && init?.method === 'POST' &&
            auth === 'Bearer offline-image-2222' && !new URL(String(url)).search) {
          const body = JSON.parse(String(init.body))
          const parts = body.contents[0].parts
          const editing = calls.length === 4
          if (parts.length !== (editing ? 2 : 1) || (editing && !parts[1].inlineData?.data) ||
              !body.generationConfig?.imageConfig?.imageSize) throw Error('incorrect Gemini payload')
          const data = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
          return Response.json({candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data}}]}}]})
        }
        if (path === '/v1/images/generations' && init?.method === 'POST' &&
            auth === 'Bearer offline-image-2222' && JSON.parse(String(init.body)).model === 'gpt-image-2') {
          return Response.json({data:[{b64_json:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='}]})
        }
        if (path === '/v1/images/edits' && auth === 'Bearer offline-image-2222' &&
            init?.body instanceof FormData && init.body.get('image[]') instanceof Blob) {
          const b64_json = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
          const frames = ['partial_image','completed'].map(stage => 'data: '+JSON.stringify({type:'image_edit.'+stage,b64_json})+'\n\n')
          return new Response(frames.join(''),{headers:{'Content-Type':'text/event-stream'}})
        }
        throw Error('unexpected request')
      }
    },{model,path,gemini})
    const page = await app.firstWindow()
    await page.route(/^https?:/,r=>r.abort())
    const open = page.getByRole('button',{name:'图片创作',exact:true}).first()
    await expect(open).toBeVisible()
    await page.evaluate(model=>{
      const profile = {id:'site', name:'本站', provider:'openai', model, apiMode:'images', baseUrl:'https://vip.aittco.com/v1', apiKey:''}
      localStorage.setItem('gpt-image-playground',JSON.stringify({version:2,state:{appMode:'gallery',
        settings:{...profile,activeProfileId:'site',profiles:[profile]}}}))
    },model)
    await page.reload()
    await expect(open).toBeVisible()
    const calls = () => app.evaluate(()=>Reflect.get(globalThis,'imageCalls') as string[])
    const connect = (key:string)=>page.evaluate(value=>window.workbench!.connect(value),key)
    await connect('offline-image-1111')
    expect(await calls()).toEqual(['GET /v1/models 1111'])
    await open.click()
    const billing = page.locator('[data-image-billing]')
    await billing.getByRole('checkbox').check({timeout:7000})
    await expect(billing).toContainText('1111')
    await page.locator('[data-input-bar] [contenteditable=true]').first().fill('Quiet river')
    await connect('offline-image-2222')
    const submit = page.getByRole('button',{name:'生成图像',exact:true}).first()
    await submit.click({timeout:6000})
    await expect(page.getByText(/工作台账户或图片模型已变更/)).toBeVisible()
    expect(await calls()).toHaveLength(2)
    await billing.getByRole('button',{name:'重新选择'}).click()
    await expect(billing).toContainText('2222')
    await expect(page.getByText(/工作台账户或图片模型已变更/)).toHaveCount(0,{timeout:10000})
    await page.locator('#image-generation-composer').screenshot({path:info.outputPath(model+'-account.png')})
    await submit.click()
    await expect.poll(calls).toEqual(['GET /v1/models 1111','GET /v1/models 2222',generate])
    const rows = ()=>page.evaluate(async()=>{
      const db = await new Promise<IDBDatabase>(resolve=>{
        const req=indexedDB.open('gpt-image-playground')
        req.onsuccess=()=>resolve(req.result)
      })
      try {
        return await new Promise(resolve=>{
          const req=db.transaction('tasks').objectStore('tasks').getAll()
          req.onsuccess=()=>resolve(req.result.map(row=>[row.status,row.outputImages.length,row.workbenchImage,/offline-image|accountId/.test(JSON.stringify(row))]))
        })
      } finally { db.close() }
    })
    await expect.poll(rows).toEqual([['done',1,true,false]])
    await page.locator('[data-input-bar] input[type=file][multiple]').first().setInputFiles({
      name:'river.png',mimeType:'image/png',
      buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'),
    })
    await expect(page.locator('[data-input-image-index="0"]').first()).toBeVisible()
    await page.locator('[data-input-bar] [contenteditable=true]').first().fill('Edit the river')
    await submit.click({timeout:6000})
    await expect.poll(calls).toEqual(['GET /v1/models 1111','GET /v1/models 2222',generate,edit])
    await expect.poll(rows).toEqual([['done',1,true,false],['done',1,true,false]])
  } finally { await app.close() }
})
