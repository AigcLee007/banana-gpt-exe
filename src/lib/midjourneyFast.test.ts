import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PARAMS } from '../types'
import { createDefaultOpenAIProfile, DEFAULT_SETTINGS, normalizeSettings } from './apiProfiles'
import { getBananaModelCreditLabel } from './bananaModels'
import { getImageModelFamily, rememberImageModelLine, parseImageModelLineMemory } from './imageModelSelection'
import { buildMidjourneyRequest, callMidjourneyImageApi } from './midjourneyImageApi'
import { MIDJOURNEY_FAST_MODEL, MIDJOURNEY_MODEL, getMidjourneyVersionOptions } from './midjourneyVersions'
import { normalizeParamsForSettings } from './paramCompatibility'

const json = (body: unknown, status = 200) => Response.json(body, { status })
const profile = () => createDefaultOpenAIProfile({ model: MIDJOURNEY_FAST_MODEL, apiKey: 'mock-key', baseUrl: 'https://vip.aittco.com/v1', apiProxy: false })
const options = () => ({ settings: DEFAULT_SETTINGS, prompt: 'a white cup', params: { ...DEFAULT_PARAMS, size: '16:9', n: 4 }, inputImageDataUrls: [] as string[] })
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })

describe('Midjourney fixed 8.2 bargain line', () => {
  it('shares the existing family, retains actual model memory and prices per task', () => {
    const family = getImageModelFamily(MIDJOURNEY_FAST_MODEL)!
    expect(family.id).toBe('midjourney-v82')
    expect(family.lines.map(l => l.model)).toEqual([MIDJOURNEY_MODEL, MIDJOURNEY_FAST_MODEL])
    expect(family.lines[1].label).toBe('官转特价线路')
    expect(getBananaModelCreditLabel(MIDJOURNEY_FAST_MODEL)).toBe('2 💎/图，8 💎/组')
    expect(getBananaModelCreditLabel(MIDJOURNEY_MODEL)).toBe('3 💎/图，12 💎/组')
    expect(parseImageModelLineMemory(JSON.stringify(rememberImageModelLine({}, MIDJOURNEY_FAST_MODEL))))
      .toEqual({'midjourney-v82':MIDJOURNEY_FAST_MODEL})
  })

  it('sends only the plugin whitelist, with n=1 and no version, quality, HD or GPT fields', () => {
    const opts = options()
    opts.params = { ...opts.params, midjourneyVersion:'6.1', midjourneyNijiVersion:'7', midjourneyHd:true, midjourneyQuality:'2', quality:'max', output_format:'gif' }
    const refs = ['data:image/png;base64,YQ==','https://example.com/ref.png']
    expect(buildMidjourneyRequest({...opts,inputImageDataUrls:refs},profile())).toEqual({
      model:MIDJOURNEY_FAST_MODEL,prompt:'a white cup',size:'16:9',n:1,images:refs,
    })
    expect(buildMidjourneyRequest(options(),profile())).not.toHaveProperty('images')
  })

  it('supports five references and plugin integer aspect ratios, rejects excess refs and masks', () => {
    const opts = { ...options(), params:{...options().params,size:'7:5'}, inputImageDataUrls:Array(5).fill('https://example.com/ref.png') }
    expect(buildMidjourneyRequest(opts,profile()).images).toHaveLength(5)
    expect(() => buildMidjourneyRequest({...opts,inputImageDataUrls:[...opts.inputImageDataUrls,'https://example.com/6.png']},profile())).toThrow('最多 5')
    expect(() => buildMidjourneyRequest({...opts,maskDataUrl:'data:image/png;base64,YQ=='},profile())).toThrow('遮罩')
    for(const size of ['0:1','10000:1','1024x1024','auto']) expect(() => buildMidjourneyRequest({...opts,params:{...opts.params,size}},profile())).toThrow('比例')
  })

  it('normalizes Niji and old quality on line switch and only offers fixed 8.2', () => {
    const p = profile()
    const settings = normalizeSettings({ ...DEFAULT_SETTINGS,profiles:[p],activeProfileId:p.id })
    const params = normalizeParamsForSettings({...options().params,midjourneyNijiVersion:'7',midjourneyHd:true,midjourneyQuality:'2'},settings)
    expect(params).toMatchObject({midjourneyVersion:'8.2',quality:'auto'})
    expect(params.midjourneyNijiVersion).toBeUndefined()
    expect(params.midjourneyHd).toBeUndefined()
    expect(getMidjourneyVersionOptions(MIDJOURNEY_FAST_MODEL)).toEqual([{label:'Midjourney 8.2',value:'mj:8.2'}])
    expect(getMidjourneyVersionOptions(MIDJOURNEY_MODEL)).toHaveLength(12)
  })

  it('submits JSON once, sends data URLs directly and collects every result image', async () => {
    const enqueue = vi.fn()
    const refs = ['data:image/png;base64,YQ==']
    const fetchMock = vi.spyOn(globalThis,'fetch').mockImplementation(async(url,init) => {
      if(init?.method==='POST') {
        expect(url).toBe('https://vip.aittco.com/mouxihub-midjourney-v82/generations')
        expect(new Headers(init.headers).get('Content-Type')).toBe('application/json')
        expect(JSON.parse(init.body as string)).toMatchObject({model:MIDJOURNEY_FAST_MODEL,n:1,images:refs})
        return json({task_id:'new-fast-task'})
      }
      expect(url).toBe('https://vip.aittco.com/mouxihub-midjourney-v82/tasks/new-fast-task')
      return json({status:'SUCCESS',result:{data:Array.from({length:5},()=>({b64_json:'YQ=='}))}})
    })
    const result = await callMidjourneyImageApi({...options(),inputImageDataUrls:refs,onMidjourneyTaskEnqueued:enqueue},profile())
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(enqueue).toHaveBeenCalledWith({taskId:'new-fast-task'})
    expect(result.images).toHaveLength(5)
    expect(result.actualParams).toMatchObject({n:1,midjourneyVersion:'8.2'})
  })

  it('resumes the saved Fast task through its own path without re-submission', async () => {
    const fetchMock=vi.spyOn(globalThis,'fetch').mockResolvedValue(json({status:'SUCCESS',result:{data:[{b64_json:'YQ=='}]}}))
    await callMidjourneyImageApi({...options(),resumeMidjourneyTaskId:'saved-fast'},profile())
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(fetchMock.mock.calls[0][0]).toBe('https://vip.aittco.com/mouxihub-midjourney-v82/tasks/saved-fast')
    expect(fetchMock.mock.calls[0][1]?.method).toBe('GET')
  })

  it('retries a failed query after five seconds and never creates another task', async () => {
    vi.useFakeTimers()
    const fetchMock=vi.spyOn(globalThis,'fetch').mockResolvedValueOnce(json({error:'busy'},503))
      .mockResolvedValueOnce(json({status:'SUCCESS',result:{data:[{b64_json:'YQ=='}]}}))
    const pending=callMidjourneyImageApi({...options(),resumeMidjourneyTaskId:'retry-fast'},profile())
    await vi.advanceTimersByTimeAsync(5000)
    expect((await pending).images).toHaveLength(1)
    expect(fetchMock.mock.calls.every(([,init])=>init?.method==='GET')).toBe(true)
  })

  it('reports task failure with the durable task ID', async () => {
    vi.spyOn(globalThis,'fetch').mockResolvedValue(json({status:'FAILURE',error:{message:'drawing failed'}}))
    await expect(callMidjourneyImageApi({...options(),resumeMidjourneyTaskId:'failed-fast'},profile()))
      .rejects.toMatchObject({taskId:'failed-fast',phase:'failure',message:'drawing failed'})
  })
})
