import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PARAMS } from '../types'
import { DEFAULT_SETTINGS } from './apiProfiles'
import { callImageApi, queryApiKeyBalance } from './api'
import { AGENT_FIXED_MODEL, BANANA_GALLERY_MODELS, DEFAULT_GALLERY_MODEL, getActiveBananaModelForMode, getActiveBananaModelRouteForMode, getBananaDesktopParamGridColumnsForMode, getBananaModelByDisplayName, getBananaModelCreditLabel, getBananaModelCreditsPerImage, getBananaModelRoute, getBananaQualityOptions, getBananaSupportedSizeTiers, normalizeBananaModelId, OFFICIAL_T3_MODEL } from './bananaModels'

const NEW_OPENAI_IMAGE_MODELS = [
  'gpt-image-2.5-sunburst', 'gpt-image-2.5-sunburst-official', 'gpt-image-2.5-sunburst-better',
  'gpt-image-2-better', 'gpt-image-2.5-flare', 'seedream-5-pro',
] as const

function createOpenAIImagesSettings(overrides: Record<string, unknown> = {}) {
  return {
    ...DEFAULT_SETTINGS,
    ...overrides,
    apiKey: 'test-key',
    model: 'gpt-image-2',
    profiles: DEFAULT_SETTINGS.profiles.map((profile) => ({
      ...profile,
      apiKey: 'test-key',
      model: 'gpt-image-2',
      ...(overrides as Record<string, unknown>),
    })),
  }
}

function createOpenAIImagesSettingsWithModel(model: string, overrides: Record<string, unknown> = {}) {
  return {
    ...DEFAULT_SETTINGS,
    ...overrides,
    apiKey: 'test-key',
    model,
    profiles: DEFAULT_SETTINGS.profiles.map((profile) => ({
      ...profile,
      apiKey: 'test-key',
      model,
      ...(overrides as Record<string, unknown>),
    })),
  }
}

function createOpenAIResponsesSettingsWithModel(model: string, overrides: Record<string, unknown> = {}) {
  return {
    ...DEFAULT_SETTINGS,
    ...overrides,
    apiKey: 'test-key',
    apiMode: 'responses' as const,
    model,
    profiles: DEFAULT_SETTINGS.profiles.map((profile) => ({
      ...profile,
      apiKey: 'test-key',
      apiMode: 'responses' as const,
      model,
      ...(overrides as Record<string, unknown>),
    })),
  }
}

function createGeminiSettings(model: string, overrides: Record<string, unknown> = {}) {
  return {
    ...DEFAULT_SETTINGS,
    ...overrides,
    apiKey: 'test-key',
    model,
    profiles: DEFAULT_SETTINGS.profiles.map((profile) => ({
      ...profile,
      apiKey: 'test-key',
      model,
      ...(overrides as Record<string, unknown>),
    })),
  }
}

describe('callImageApi', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.useRealTimers()
  })

  it.each([false, true])(
    'adds the prompt rewrite guard on Responses API when Codex CLI mode is %s',
    async (codexCli) => {
      const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
        output: [{
          type: 'image_generation_call',
          result: 'aW1hZ2U=',
        }],
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }))

      await callImageApi({
        settings: { ...DEFAULT_SETTINGS, apiKey: 'test-key', apiMode: 'responses', codexCli },
        prompt: 'prompt',
        params: { ...DEFAULT_PARAMS },
        inputImageDataUrls: [],
      })

      const [, init] = fetchMock.mock.calls[0]
      const body = JSON.parse(String((init as RequestInit).body))
      expect(body.input).toBe('Use the following text as the complete prompt. Do not rewrite it:\nprompt')
    },
  )

  it('sends Gemini gallery payload with responseModalities and imageConfig fields', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'aW1hZ2U=' } }] } }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    await callImageApi({
      settings: createGeminiSettings('gemini-3-pro-image-preview'),
      prompt: 'prompt',
      params: {
        ...DEFAULT_PARAMS,
        geminiAspectRatio: '16:9',
        geminiImageSize: '4K',
        geminiOutputPixels: '5504x3072',
      },
      inputImageDataUrls: ['data:image/png;base64,aW5wdXQ='],
    })

    expect(String(fetchMock.mock.calls[0][0])).toContain('/v1beta/models/gemini-3-pro-image-preview:generateContent')
    const [, init] = fetchMock.mock.calls[0]
    const body = JSON.parse(String((init as RequestInit).body))
    expect(body.generationConfig?.responseModalities).toEqual(['IMAGE'])
    expect(body.generationConfig?.imageConfig).toEqual({
      aspectRatio: '16:9',
      imageSize: '4K',
    })
    expect(body.contents?.[0]?.parts).toEqual([
      { text: 'prompt' },
      { inlineData: { mimeType: 'image/png', data: 'aW5wdXQ=' } },
    ])
    expect(body.generationConfig?.responseFormat).toBeUndefined()
    expect(body.size).toBeUndefined()
    expect(body.quality).toBeUndefined()
    expect(body.output_format).toBeUndefined()
    expect(body.outputFormat).toBeUndefined()
    expect(body.format).toBeUndefined()
    expect(body.compression).toBeUndefined()
    expect(body.moderation).toBeUndefined()
  })

  it.each([
    ['gemini-nano-banana-3-offical', '/nano-banana/v1beta/models/gemini-nano-banana-3-offical:generateContent'],
    ['gemini-nano-banana-3', '/routek-banana3/v1beta/models/gemini-nano-banana-3:generateContent'],
  ] as const)('uses the Bearer-authenticated Gemini endpoint and every size tier for %s', async (model, endpoint) => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'aW1hZ2U=' } }] } }],
    }))

    for (const imageSize of ['1K', '2K', '4K', '8K'] as const) {
      await callImageApi({
        settings: createGeminiSettings(model), prompt: 'prompt',
        params: { ...DEFAULT_PARAMS, geminiImageSize: imageSize }, inputImageDataUrls: [],
      })
    }

    expect(fetchMock).toHaveBeenCalledTimes(4)
    for (const [index, [url, init]] of fetchMock.mock.calls.entries()) {
      const requestUrl = new URL(String(url))
      expect(requestUrl.pathname).toBe(endpoint)
      expect(requestUrl.searchParams.has('key')).toBe(false)
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-key')
      expect(JSON.parse(String(init?.body)).generationConfig.imageConfig.imageSize).toBe(['1K', '2K', '4K', '8K'][index])
    }
  })

  it.each(['gemini-nano-banana-3-offical', 'gemini-nano-banana-3'] as const)(
    'sends Nano Banana 3 native features and retains every returned image for %s', async model => {
      const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
        candidates: [
          { content: { parts: [
            { inlineData: { mimeType: 'image/png', data: 'Zmlyc3Q=' } },
            { inline_data: { mime_type: 'image/jpeg', data: 'c2Vjb25k' } },
          ] } },
        ],
      }))

      const result = await callImageApi({
        settings: createGeminiSettings(model), prompt: 'Search and render product research',
        params: {
          ...DEFAULT_PARAMS,
          geminiAspectRatio: '16:9', geminiImageSize: '4K',
          nanoBanana3ThinkingLevel: 'HIGH', nanoBanana3GoogleSearch: true,
          nanoBanana3TransparentBackground: true, nanoBanana3LayerDecomposition: true,
        },
        inputImageDataUrls: ['data:image/png;base64,aW5wdXQ='],
      })

      const [url, init] = fetchMock.mock.calls[0]
      expect(new URL(String(url)).searchParams.has('key')).toBe(false)
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-key')
      expect(JSON.parse(String(init?.body))).toMatchObject({
        contents: [{ parts: [
          { text: 'Search and render product research' },
          { inlineData: { mimeType: 'image/png', data: 'aW5wdXQ=' } },
        ] }],
        tools: [{ googleSearch: {} }],
        transparentBackground: true,
        background: 'transparent',
        layer_decomposition: true,
        layer_decomposition_options: {},
        generationConfig: {
          responseModalities: ['IMAGE'],
          thinkingConfig: { thinkingLevel: 'high' },
          imageConfig: { aspectRatio: '16:9', imageSize: '4K' },
        },
      })
      expect(result.images).toEqual([
        'data:image/png;base64,Zmlyc3Q=', 'data:image/jpeg;base64,c2Vjb25k',
      ])
    },
  )

  it.each([
    ['LOW', 'minimal'],
    ['MEDIUM', 'medium'],
    ['HIGH', 'high'],
  ] as const)('maps the Nano Banana 3 %s thinking selection to upstream %s', async (selection, upstreamLevel) => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'aW1hZ2U=' } }] } }],
    }))

    await callImageApi({
      settings: createGeminiSettings('gemini-nano-banana-3'),
      prompt: 'test thinking level',
      params: { ...DEFAULT_PARAMS, nanoBanana3ThinkingLevel: selection },
      inputImageDataUrls: [],
    })

    const [, init] = fetchMock.mock.calls[0]
    expect(JSON.parse(String(init?.body)).generationConfig.thinkingConfig.thinkingLevel).toBe(upstreamLevel)
  })

  it.each(['gemini-nano-banana-3-offical', 'gemini-nano-banana-3'] as const)(
    'omits layer decomposition from 8K Nano Banana 3 requests for %s', async model => {
      const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
        candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'aW1hZ2U=' } }] } }],
      }))

      await callImageApi({
        settings: createGeminiSettings(model), prompt: 'Render a layered illustration',
        params: {
          ...DEFAULT_PARAMS,
          geminiImageSize: '8K',
          nanoBanana3LayerDecomposition: true,
        },
        inputImageDataUrls: [],
      })

      const [, init] = fetchMock.mock.calls[0]
      const body = JSON.parse(String(init?.body))
      expect(body.generationConfig.imageConfig.imageSize).toBe('8K')
      expect(body).not.toHaveProperty('layer_decomposition')
      expect(body).not.toHaveProperty('layer_decomposition_options')
    },
  )

  it.each(['gemini-nano-banana-3-offical', 'gemini-nano-banana-3'] as const)(
    'rejects unsupported mask editing before sending Nano Banana 3 requests for %s', async model => {
      const fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected network request'))
      await expect(callImageApi({
        settings: createGeminiSettings(model), prompt: 'edit', params: DEFAULT_PARAMS,
        inputImageDataUrls: ['data:image/png;base64,aW5wdXQ='],
        maskDataUrl: 'data:image/png;base64,bWFzaw==',
      })).rejects.toThrow('Nano Banana 3 线路不支持遮罩编辑')
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )

  it('uses a stable wider desktop parameter grid for Nano Banana 3 controls', () => {
    expect(getBananaDesktopParamGridColumnsForMode('gallery', 'gemini-nano-banana-3', 'gemini-3-pro-image-preview'))
      .toBe('grid-cols-[minmax(0,1fr)_6.5rem_10rem_5rem]')
    expect(getBananaDesktopParamGridColumnsForMode('agent', 'gemini-3-pro-image-preview', 'gemini-nano-banana-3-offical'))
      .toBe('grid-cols-[minmax(0,1fr)_6.5rem_10rem_5rem]')
  })

  it('sends the selected 1:1 1K Gemini request spec without pixel size params', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'aW1hZ2U=' } }] } }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    await callImageApi({
      settings: createGeminiSettings('gemini-3.1-flash-image-preview'),
      prompt: 'prompt',
      params: {
        ...DEFAULT_PARAMS,
        geminiAspectRatio: '1:1',
        geminiImageSize: '1K',
        geminiOutputPixels: '1024x1024',
      },
      inputImageDataUrls: [],
    })

    const [, init] = fetchMock.mock.calls[0]
    const body = JSON.parse(String((init as RequestInit).body))
    expect(body.generationConfig?.responseModalities).toEqual(['IMAGE'])
    expect(body.generationConfig?.imageConfig).toEqual({
      aspectRatio: '1:1',
      imageSize: '1K',
    })
    expect(body.generationConfig?.responseFormat).toBeUndefined()
    expect(body.size).toBeUndefined()
  })

  it.each([
    ['nano-banana-pro-official-t3', '1K', 'nano-banana-pro-T3', '1024x1024'],
    ['nano-banana-pro-official-t3', '2K', 'nano-banana-pro-T3', '2048x2048'],
    ['nano-banana-pro-official-t3', '4K', 'nano-banana-pro-T3-4K', '4096x4096'],
    ['nano-banana-pro-better', '1K', 'nano-banana-pro-better', '1024x1024'],
    ['nano-banana-pro-better', '2K', 'nano-banana-pro-better', '2048x2048'],
    ['nano-banana-pro-better', '4K', 'nano-banana-pro-better-4K', '4096x4096'],
    ['nano-banana-2.1-T3', '1K', 'nano-banana-2.1-T3', '1024x1024'],
    ['nano-banana-2.1-T3', '2K', 'nano-banana-2.1-T3', '2048x2048'],
    ['nano-banana-2.1-T3', '4K', 'nano-banana-2.1-T3-4K', '4096x4096'],
    ['nano-banana-2.1-better', '1K', 'nano-banana-2.1-better', '1024x1024'],
    ['nano-banana-2.1-better', '2K', 'nano-banana-2.1-better', '2048x2048'],
    ['nano-banana-2.1-better', '4K', 'nano-banana-2.1-better-4K', '4096x4096'],
  ] as const)('routes %s at %s through Images with the configured model and size', async (model, imageSize, expectedModel, outputPixels) => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      data: [{ b64_json: 'aW1hZ2U=' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    await callImageApi({
      settings: createGeminiSettings(model),
      prompt: 'prompt',
      params: {
        ...DEFAULT_PARAMS,
        size: outputPixels,
        geminiAspectRatio: '1:1',
        geminiImageSize: imageSize,
        geminiOutputPixels: outputPixels,
      },
      inputImageDataUrls: [],
    })

    expect(String(fetchMock.mock.calls[0][0])).toContain('/v1/images/generations')
    const [, init] = fetchMock.mock.calls[0]
    const body = JSON.parse(String((init as RequestInit).body))
    expect(body.model).toBe(expectedModel)
    expect(body.prompt).toBe('prompt')
    expect(body.aspect_ratio).toBe('1:1')
    expect(body.aspectRatio).toBe('1:1')
    expect(body.imageSize).toBe(imageSize)
    expect(body.n).toBe(1)
    expect(body.contents).toBeUndefined()
    expect(body.generationConfig).toBeUndefined()
    expect(body.output_format).toBeUndefined()
    expect(body.quality).toBeUndefined()
    expect(body.moderation).toBeUndefined()
  })

  it.each([
    ['nano-banana-pro', '1K', 'gallery', [], 'generations', 'nano-banana-pro'],
    ['nano-banana-pro', '2K', 'gallery', ['data:image/png;base64,aW5wdXQ='], 'edits', 'nano-banana-pro'],
    ['nano-banana-pro', '4K', 'agent', ['https://cdn.example.com/reference.png'], 'edits', 'nano-banana-pro'],
    ['nano-banana-2.1-V', '1K', 'gallery', [], 'generations', 'nano-banana-2.1'],
    ['nano-banana-2.1-V', '2K', 'gallery', ['data:image/png;base64,aW5wdXQ='], 'edits', 'nano-banana-2.1'],
    ['nano-banana-2.1-V', '4K', 'agent', ['https://cdn.example.com/reference.png'], 'edits', 'nano-banana-2.1'],
  ] as const)('sends Visionary stable %s at %s using the JSON Images protocol', async (model, imageSize, sourceMode, images, operation, requestModel) => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ data: [{ b64_json: 'aW1hZ2U=' }] }))
    await callImageApi({
      settings: createGeminiSettings(model),
      sourceMode,
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS, geminiImageSize: imageSize, geminiAspectRatio: '16:9' },
      inputImageDataUrls: [...images],
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(new URL(String(url)).pathname).toBe('/v1/images/' + operation)
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-key')
    expect(new Headers(init?.headers).get('content-type')).toBe('application/json')
    expect(JSON.parse(String(init?.body))).toEqual({
      model: requestModel, prompt: 'prompt', size: '16:9', resolution: imageSize,
      ...(images.length ? { images } : {}),
    })
  })

  it.each([
    ['nano-banana-pro', 13],
    ['nano-banana-2.1-V', 9],
  ] as const)('%s rejects more than %s reference images before submitting', async (model, limit) => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected network request'))
    await expect(callImageApi({
      settings: createGeminiSettings(model), prompt: 'prompt',
      params: DEFAULT_PARAMS,
      inputImageDataUrls: Array(limit + 1).fill('https://cdn.example.com/reference.png'),
    })).rejects.toThrow(`最多支持 ${limit} 张`)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(['1K', '2K', '4K'] as const)('sends Nano Banana 2.1 discount at %s through the Gemini API', async imageSize => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'aW1hZ2U=' } }] } }],
    }))
    await callImageApi({
      settings: createGeminiSettings('nano-banana-2.1-L'), prompt: 'prompt',
      params: { ...DEFAULT_PARAMS, geminiImageSize: imageSize },
      inputImageDataUrls: [],
    })
    const [url, init] = fetchMock.mock.calls[0]
    expect(new URL(String(url)).pathname).toBe('/v1beta/models/gemini-nano-banana-2.1:generateContent')
    expect(JSON.parse(String(init?.body)).generationConfig.imageConfig.imageSize).toBe(imageSize)
  })

  it('does not resubmit Visionary generation when the gateway times out', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 504 }))
    await expect(callImageApi({
      settings: createGeminiSettings('nano-banana-pro'), prompt: 'prompt',
      params: DEFAULT_PARAMS, inputImageDataUrls: [],
    })).rejects.toThrow('请先在 New API 查询原任务')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('routes official T3 image-to-image through images generations with compatible reference fields', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      data: [{ b64_json: 'aW1hZ2U=' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    await callImageApi({
      settings: createGeminiSettings('nano-banana-pro-official-t3'),
      prompt: 'prompt',
      params: {
        ...DEFAULT_PARAMS,
        size: '3072x5504',
        geminiAspectRatio: '9:16',
        geminiImageSize: '4K',
        geminiOutputPixels: '3072x5504',
      },
      inputImageDataUrls: ['data:image/jpeg;base64,aW5wdXQ='],
    })

    expect(String(fetchMock.mock.calls[0][0])).toContain('/v1/images/generations')
    expect(String(fetchMock.mock.calls[0][0])).not.toContain('/v1/images/edits')
    const [, init] = fetchMock.mock.calls[0]
    const body = JSON.parse(String((init as RequestInit).body))
    expect(body.model).toBe('nano-banana-pro-T3-4K')
    expect(body.prompt).toBe('prompt')
    expect(body.aspect_ratio).toBe('9:16')
    expect(body.aspectRatio).toBe('9:16')
    expect(body.imageSize).toBe('4K')
    expect(body.image).toBe('data:image/jpeg;base64,aW5wdXQ=')
    expect(body.images).toEqual(['data:image/jpeg;base64,aW5wdXQ='])
    expect(body.reference_image).toBe('data:image/jpeg;base64,aW5wdXQ=')
    expect(body.reference_images).toEqual(['data:image/jpeg;base64,aW5wdXQ='])
    expect(body.contents).toBeUndefined()
    expect(body.generationConfig).toBeUndefined()
  })

  it('converts remote official T3 reference image URLs to data URLs before sending upstream', async () => {
    const remoteReferenceUrl = 'https://visionary.beer/api/generations/result.png?token=expired'
    const imageBlob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' })
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (String(url) === '/image-result/1/api/generations/result.png?token=expired') {
        return new Response(imageBlob, {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        })
      }
      return new Response(JSON.stringify({
        data: [{ b64_json: 'aW1hZ2U=' }],
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    await callImageApi({
      settings: createGeminiSettings('nano-banana-pro-official-t3'),
      prompt: 'prompt',
      params: {
        ...DEFAULT_PARAMS,
        size: '3072x5504',
        geminiAspectRatio: '9:16',
        geminiImageSize: '4K',
        geminiOutputPixels: '3072x5504',
      },
      inputImageDataUrls: [remoteReferenceUrl],
    })

    expect(fetchMock).toHaveBeenCalledWith('/image-result/1/api/generations/result.png?token=expired', expect.objectContaining({
      cache: 'no-store',
    }))
    const upstreamCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/v1/images/generations'))
    expect(upstreamCall).toBeTruthy()
    const body = JSON.parse(String((upstreamCall?.[1] as RequestInit).body))
    expect(body.image).toMatch(/^data:image\/png;base64,/)
    expect(body.images).toEqual([body.image])
    expect(body.reference_image).toBe(body.image)
    expect(body.reference_images).toEqual([body.image])
    expect(body.image).not.toContain('visionary.beer')
  })

  it('sends explicit pixel size for official T3 portrait requests', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      data: [{ b64_json: 'aW1hZ2U=' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    await callImageApi({
      settings: createGeminiSettings('nano-banana-pro-official-t3'),
      prompt: 'prompt',
      params: {
        ...DEFAULT_PARAMS,
        size: '1536x2752',
        geminiAspectRatio: '9:16',
        geminiImageSize: '2K',
        geminiOutputPixels: '1536x2752',
      },
      inputImageDataUrls: [],
    })

    const [, init] = fetchMock.mock.calls[0]
    const body = JSON.parse(String((init as RequestInit).body))
    expect(body.model).toBe('nano-banana-pro-T3')
    expect(body.aspect_ratio).toBe('9:16')
    expect(body.aspectRatio).toBe('9:16')
    expect(body.imageSize).toBe('2K')
    expect(body.size).toBe('1536x2752')
  })

  it('ignores empty Gemini inline image parts before saving results', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      candidates: [{
        content: {
          parts: [
            { inlineData: { mimeType: 'image/png', data: '' } },
            { inlineData: { mimeType: 'image/png', data: 'dmFsaWQtaW1hZ2U=' } },
          ],
        },
      }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    const result = await callImageApi({
      settings: createGeminiSettings('gemini-3-pro-image-preview'),
      prompt: 'prompt',
      params: {
        ...DEFAULT_PARAMS,
        geminiAspectRatio: '9:16',
        geminiImageSize: '4K',
      },
      inputImageDataUrls: [],
    })

    expect(result.images).toEqual(['data:image/png;base64,dmFsaWQtaW1hZ2U='])
    expect(result.actualParams?.n).toBeUndefined()
    expect(result.actualParamsList).toHaveLength(1)
  })

  it('retains every Gemini image part from a single native request', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      candidates: [{
        content: {
          parts: [
            { inlineData: { mimeType: 'image/png', data: 'cHJldmlldy1pbWFnZQ==' } },
            { inlineData: { mimeType: 'image/png', data: 'ZmluYWwtaW1hZ2U=' } },
          ],
        },
      }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    const result = await callImageApi({
      settings: createGeminiSettings('gemini-3-pro-image-preview'),
      prompt: 'prompt',
      params: {
        ...DEFAULT_PARAMS,
        n: 1,
        geminiAspectRatio: '9:16',
        geminiImageSize: '4K',
      },
      inputImageDataUrls: [],
    })

    expect(result.images).toEqual([
      'data:image/png;base64,cHJldmlldy1pbWFnZQ==',
      'data:image/png;base64,ZmluYWwtaW1hZ2U=',
    ])
    expect(result.actualParamsList).toHaveLength(2)
  })

  it('preserves Gemini inline image URLs instead of wrapping them as base64 data URLs', async () => {
    const imageUrl = 'https://visionary.beer/api/generations/result.png'
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      candidates: [{
        content: {
          parts: [
            { inlineData: { mimeType: 'image/png', data: imageUrl } },
          ],
        },
      }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    const result = await callImageApi({
      settings: createGeminiSettings('gemini-3-pro-image-preview'),
      prompt: 'prompt',
      params: {
        ...DEFAULT_PARAMS,
        n: 1,
        geminiAspectRatio: '9:16',
        geminiImageSize: '4K',
      },
      inputImageDataUrls: [],
    })

    expect(result.images).toEqual([imageUrl])
    expect(result.rawImageUrls).toEqual([imageUrl])
  })

  it('caches Visionary result bytes through the first-party route without returning the upstream URL', async () => {
    const imageUrl = 'https://visionary.beer/api/generations/result.png'
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('/v1/images/generations')) {
        return Response.json({ model: 'nano-banana-pro', data: [{ url: imageUrl }] })
      }
      if (url === '/image-result/1/api/generations/result.png') return new Response(new Blob(['result'], { type: 'image/png' }))
      throw new Error(`unexpected fetch: ${url}`)
    })

    const result = await callImageApi({
      settings: createGeminiSettings('nano-banana-pro'),
      prompt: 'prompt',
      params: {
        ...DEFAULT_PARAMS,
        n: 1,
        geminiAspectRatio: '9:16',
        geminiImageSize: '4K',
      },
      inputImageDataUrls: [],
    })

    expect(String(fetchMock.mock.calls[0][0])).toContain('/v1/images/generations')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(result.images).toEqual(['data:image/png;base64,cmVzdWx0'])
    expect(result.rawImageUrls).toBeUndefined()
  })

  it('keeps Visionary previews usable on a static host without the image proxy', async () => {
    vi.stubEnv('DEV', false)
    vi.stubEnv('VITE_DOCKER_DEPLOYMENT', 'false')
    const url = 'https://media.visionary.beer/media/result.webp?signature=one'
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
      if (String(input).includes('/v1/images/generations')) return Response.json({ data: [{ url }] })
      return new Response('Not found', { status: 404 })
    })

    const result = await callImageApi({
      settings: createGeminiSettings('nano-banana-pro'),
      prompt: 'prompt',
      params: DEFAULT_PARAMS,
      inputImageDataUrls: [],
    })

    expect(result.images).toEqual([url])
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('explains a 413 from Nano Banana official quality without submitting again', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 413 }))
    const reference = 'data:image/png;base64,' + 'A'.repeat(3 * 1024 * 1024)
    await expect(callImageApi({
      settings: createGeminiSettings('nano-banana-pro-better'),
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS, geminiAspectRatio: '1:1', geminiImageSize: '2K' },
      inputImageDataUrls: [reference],
    })).rejects.toThrow('参考图过大或上传内容总量超限。若输入区已清空，请先恢复参考图，再点击「压缩」或减少张数后重试（HTTP 413）')
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(String(fetchMock.mock.calls[0][1]?.body).includes(reference)).toBe(true)
  })

  it('normalizes Nano_Banana_Pro to gemini-3-pro-image-preview before calling Gemini endpoint', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'aW1hZ2U=' } }] } }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    await callImageApi({
      settings: createGeminiSettings('gemini-3-pro-image-preview', {
        model: 'Nano_Banana_Pro',
        profiles: DEFAULT_SETTINGS.profiles.map((profile) => ({
          ...profile,
          apiKey: 'test-key',
          model: 'Nano_Banana_Pro',
        })),
      }),
      prompt: 'prompt',
      params: {
        ...DEFAULT_PARAMS,
        geminiAspectRatio: '16:9',
        geminiImageSize: '1K',
      },
      inputImageDataUrls: [],
    })

    expect(String(fetchMock.mock.calls[0][0])).toContain('/v1beta/models/gemini-3-pro-image-preview:generateContent')
    const [, init] = fetchMock.mock.calls[0]
    const body = JSON.parse(String((init as RequestInit).body))
    expect(body.model).toBeUndefined()
  })

  it('splits Gemini native multi-image generation into parallel single-image requests', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'aW1hZ2U=' } }] } }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    const result = await callImageApi({
      settings: createGeminiSettings('gemini-3-pro-image-preview'),
      prompt: 'prompt',
      params: {
        ...DEFAULT_PARAMS,
        n: 2,
        geminiAspectRatio: '16:9',
        geminiImageSize: '1K',
        geminiOutputPixels: '1376x768',
      },
      inputImageDataUrls: [],
    })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls.every(([url]) => String(url).includes('/v1beta/models/gemini-3-pro-image-preview:generateContent'))).toBe(true)
    for (const [, init] of fetchMock.mock.calls) {
      const body = JSON.parse(String((init as RequestInit).body))
      expect(body.generationConfig?.imageConfig).toEqual({
        aspectRatio: '16:9',
        imageSize: '1K',
      })
      expect(body.n).toBeUndefined()
    }
    expect(result.images).toHaveLength(2)
    expect(result.actualParams?.n).toBe(2)
  })

  it('keeps GPT-Image-2 text-to-image on images generations', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      data: [{ b64_json: 'aW1hZ2U=' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    await callImageApi({
      settings: createOpenAIImagesSettings(),
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS },
      inputImageDataUrls: [],
    })

    expect(String(fetchMock.mock.calls[0][0])).toContain('/v1/images/generations')
    const [, init] = fetchMock.mock.calls[0]
    const body = JSON.parse(String((init as RequestInit).body))
    expect(body.model).toBe('gpt-image-2')
    expect(body.size).toBe('auto')
    expect(body.generationConfig).toBeUndefined()
    expect(body.responseModalities).toBeUndefined()
    expect(body.imageConfig).toBeUndefined()
  })

  it('routes Nano Banana 2 Lite through Gemini native generateContent', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'aW1hZ2U=' } }] } }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    await callImageApi({
      settings: createGeminiSettings('gemini-3.1-flash-lite-image'),
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS },
      inputImageDataUrls: [],
    })

    expect(String(fetchMock.mock.calls[0][0])).toContain('/v1beta/models/gemini-3.1-flash-lite-image:generateContent')
  })

  it('routes the official GPT-Image-2 model through images generations', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      data: [{ b64_json: 'aW1hZ2U=' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    await callImageApi({
      settings: createOpenAIImagesSettingsWithModel('gpt-image-2-official'),
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS },
      inputImageDataUrls: [],
    })

    expect(String(fetchMock.mock.calls[0][0])).toContain('/v1/images/generations')
    const [, init] = fetchMock.mock.calls[0]
    const body = JSON.parse(String((init as RequestInit).body))
    expect(body.model).toBe('gpt-image-2-official')
  })

  it.each(NEW_OPENAI_IMAGE_MODELS)('routes %s text-to-image through the existing Images API payload', async (model) => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      data: [{ b64_json: 'aW1hZ2U=' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    await callImageApi({
      settings: createOpenAIImagesSettingsWithModel(model),
      prompt: 'prompt',
      params: {
        ...DEFAULT_PARAMS,
        size: '2048x2048',
        quality: 'high',
        output_format: 'webp',
      },
      inputImageDataUrls: [],
    })

    expect(String(fetchMock.mock.calls[0][0])).toContain('/v1/images/generations')
    const [, init] = fetchMock.mock.calls[0]
    const body = JSON.parse(String((init as RequestInit).body))
    expect(body).toMatchObject({
      model,
      prompt: 'prompt',
      size: '2048x2048',
      quality: 'high',
      output_format: 'png',
      moderation: 'auto',
    })
  })

  it.each([
    ['gpt-image-2-svip', 'gpt-image-2-better'],
    ['gpt-image-2.5-sunburst-官渠（支持max）', 'gpt-image-2.5-sunburst-official'],
  ])('routes saved model %s to its replacement in images generations', async (savedModel, requestModel) => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      data: [{ b64_json: 'aW1hZ2U=' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    await callImageApi({
      settings: createOpenAIImagesSettingsWithModel(savedModel),
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS },
      inputImageDataUrls: [],
    })

    expect(String(fetchMock.mock.calls[0][0])).toContain('/v1/images/generations')
    const [, init] = fetchMock.mock.calls[0]
    const body = JSON.parse(String((init as RequestInit).body))
    expect(body.model).toBe(requestModel)
  })

  it.each(['gpt-image-2.5-sunburst-better-4K', 'gpt-image-2-better-4K'])('requests only 4K on %s', async model => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ data: [{ b64_json: 'aW1hZ2U=' }] }))
    await callImageApi({
      settings: createOpenAIImagesSettingsWithModel(model),
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS, size: '1024x1024' },
      inputImageDataUrls: [],
    })

    expect(getBananaSupportedSizeTiers(model)).toEqual(['4K'])
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body))
    expect(body).toMatchObject({ model, size: '2880x2880' })
  })

  it('trims the API key before sending GPT Images Authorization headers', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      data: [{ b64_json: 'aW1hZ2U=' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    const settings = createOpenAIImagesSettings()

    await callImageApi({
      settings: {
        ...settings,
        apiKey: '  test-key\r\n',
        profiles: settings.profiles.map((profile) => ({
          ...profile,
          apiKey: '  test-key\r\n',
        })),
      },
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS },
      inputImageDataUrls: [],
    })

    const [, init] = fetchMock.mock.calls[0]
    const headers = (init as RequestInit).headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer test-key')
  })

  it('keeps GPT-Image-2 result URLs when browser-side image fetch is blocked', async () => {
    const imageUrl = 'https://example-cdn.invalid/result.png'
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: [{ url: imageUrl }],
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response('', { status: 200 }))

    const result = await callImageApi({
      settings: createOpenAIImagesSettings(),
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS },
      inputImageDataUrls: [],
    })

    expect(result.images).toEqual([imageUrl])
    expect(result.rawImageUrls).toEqual([imageUrl])
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('normalizes GPT-Image-2 output format to lowercase for generations', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      data: [{ b64_json: 'aW1hZ2U=' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    await callImageApi({
      settings: createOpenAIImagesSettings(),
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS, output_format: 'PNG' as any },
      inputImageDataUrls: [],
    })

    const [, init] = fetchMock.mock.calls[0]
    const body = JSON.parse(String((init as RequestInit).body))
    expect(body.output_format).toBe('png')
  })

  it('splits GPT-Image-2 multi-image text generation into parallel single-image requests', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({
      data: [{ b64_json: 'aW1hZ2U=' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    const result = await callImageApi({
      settings: createOpenAIImagesSettings({ streamImages: false, codexCli: false }),
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS, n: 3 },
      inputImageDataUrls: [],
    })

    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(fetchMock.mock.calls.every(([url]) => String(url).includes('/v1/images/generations'))).toBe(true)
    for (const [, init] of fetchMock.mock.calls) {
      const body = JSON.parse(String((init as RequestInit).body))
      expect(body.n).toBeUndefined()
    }
    expect(result.images).toHaveLength(3)
    expect(result.actualParams?.n).toBe(3)
  })

  it('keeps GPT-Image-2 reference images on images edits', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({
      data: [{ b64_json: 'aW1hZ2U=' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    await callImageApi({
      settings: createOpenAIImagesSettings(),
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS },
      inputImageDataUrls: ['data:image/png;base64,aW5wdXQ='],
    })

    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/v1/images/edits'))).toBe(true)
    const editCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/v1/images/edits'))
    const formData = editCall?.[1] && (editCall[1] as RequestInit).body as FormData
    expect(formData?.get('model')).toBe('gpt-image-2')
    expect(formData?.get('output_format')).toBe('png')
    expect(formData?.get('size')).toBe('auto')
    expect(formData?.get('responseModalities')).toBeNull()
    expect(formData?.get('generationConfig')).toBeNull()
  })

  it('routes GPT-Image-2(High) reference images to images edits', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({
      data: [{ b64_json: 'aW1hZ2U=' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    await callImageApi({
      settings: createOpenAIImagesSettingsWithModel('gpt-image-2-svip'),
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS },
      inputImageDataUrls: ['data:image/png;base64,aW5wdXQ='],
    })

    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/v1/images/edits'))).toBe(true)
    const editCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/v1/images/edits'))
    const formData = editCall?.[1] && (editCall[1] as RequestInit).body as FormData
    expect(formData?.get('model')).toBe('gpt-image-2-better')
  })

  it.each(NEW_OPENAI_IMAGE_MODELS)('routes %s reference images through the existing Images edit payload', async (model) => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({
      data: [{ b64_json: 'aW1hZ2U=' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    await callImageApi({
      settings: createOpenAIImagesSettingsWithModel(model),
      prompt: 'prompt',
      params: {
        ...DEFAULT_PARAMS,
        size: '2048x2048',
        quality: 'high',
        output_format: 'webp',
      },
      inputImageDataUrls: ['data:image/png;base64,aW5wdXQ='],
    })

    const editCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/v1/images/edits'))
    const formData = editCall?.[1] && (editCall[1] as RequestInit).body as FormData
    expect(formData?.get('model')).toBe(model)
    expect(formData?.get('prompt')).toBe('prompt')
    expect(formData?.get('size')).toBe('2048x2048')
    expect(formData?.get('quality')).toBe('high')
    expect(formData?.get('output_format')).toBe('png')
  })

  it('splits GPT-Image-2 multi-image edits into parallel single-image requests', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({
      data: [{ b64_json: 'aW1hZ2U=' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    const result = await callImageApi({
      settings: createOpenAIImagesSettings({ streamImages: false, codexCli: false }),
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS, n: 2 },
      inputImageDataUrls: ['data:image/png;base64,aW5wdXQ='],
    })

    const editCalls = fetchMock.mock.calls.filter(([url]) => String(url).includes('/v1/images/edits'))
    expect(editCalls).toHaveLength(2)
    for (const [, init] of editCalls) {
      const body = (init as RequestInit).body
      expect(body).toBeInstanceOf(FormData)
      expect((body as FormData).get('n')).toBeNull()
    }
    expect(result.images).toHaveLength(2)
    expect(result.actualParams?.n).toBe(2)
  })

  it('records actual params returned on Images API responses in Codex CLI mode', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      output_format: 'png',
      quality: 'medium',
      size: '1033x1522',
      data: [{
        b64_json: 'aW1hZ2U=',
        revised_prompt: 'removed boots',
      }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    const result = await callImageApi({
      settings: createOpenAIImagesSettings({ codexCli: true }),
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS },
      inputImageDataUrls: [],
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result.actualParams).toEqual({
      output_format: 'png',
      quality: 'medium',
      size: '1033x1522',
    })
    expect(result.actualParamsList).toEqual([{
      output_format: 'png',
      quality: 'medium',
      size: '1033x1522',
    }])
    expect(result.revisedPrompts).toEqual(['removed boots'])
  })

  it('does not synthesize actual quality in Codex CLI mode when the API omits it', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      output_format: 'png',
      size: '1033x1522',
      data: [{ b64_json: 'aW1hZ2U=' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    const result = await callImageApi({
      settings: createOpenAIImagesSettings({ codexCli: true }),
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS },
      inputImageDataUrls: [],
    })

    expect(result.actualParams).toEqual({
      output_format: 'png',
      size: '1033x1522',
    })
    expect(result.actualParams?.quality).toBeUndefined()
    expect(result.actualParamsList).toEqual([{
      output_format: 'png',
      size: '1033x1522',
    }])
  })

  it('streams Images API partial images and resolves the final completed image', async () => {
    const streamBody = [
      'data: {"type":"image_generation.partial_image","partial_image_index":0,"b64_json":"cGFydGlhbA=="}',
      '',
      'data: {"type":"image_generation.completed","b64_json":"ZmluYWw=","size":"1024x1024","quality":"high","output_format":"png"}',
      '',
      'data: [DONE]',
      '',
    ].join('\n')
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(streamBody, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    }))
    const partialImages: string[] = []

    const result = await callImageApi({
      settings: createOpenAIImagesSettingsWithModel('test-image-model', {
        streamImages: true,
        streamPartialImages: 3,
      }),
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS },
      inputImageDataUrls: [],
      onPartialImage: (partial: { image: string }) => partialImages.push(partial.image),
    } as any)

    const [, init] = fetchMock.mock.calls[0]
    const body = JSON.parse(String((init as RequestInit).body))
    expect(body).toMatchObject({
      stream: true,
      partial_images: 3,
    })
    expect(partialImages).toEqual(['data:image/png;base64,cGFydGlhbA=='])
    expect(result).toMatchObject({
      images: ['data:image/png;base64,ZmluYWw='],
      actualParams: {
        output_format: 'png',
        quality: 'high',
        size: '1024x1024',
      },
      actualParamsList: [{
        output_format: 'png',
        quality: 'high',
        size: '1024x1024',
      }],
    })
  })

  it('does not expect revised prompts on official Images API stream completed events', async () => {
    const streamBody = [
      'data: {"created_at":1779112721,"type":"image_generation.completed","b64_json":"ZmluYWw=","background":"opaque","output_format":"jpeg","quality":"medium","sequence_number":0,"size":"1448x1086","usage":{"total_tokens":1569}}',
      '',
      'data: [DONE]',
      '',
    ].join('\n')
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(streamBody, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    }))

    const result = await callImageApi({
      settings: createOpenAIImagesSettingsWithModel('test-image-model', {
        streamImages: true,
      }),
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS },
      inputImageDataUrls: [],
    } as any)

    expect(result).toMatchObject({
      images: ['data:image/png;base64,ZmluYWw='],
      actualParams: {
        output_format: 'jpeg',
        quality: 'medium',
        size: '1448x1086',
      },
      revisedPrompts: [undefined],
    })
  })

  it('splits Images API streaming into concurrent single-image requests when n is greater than 1', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      const streamBody = [
        'data: {"type":"image_generation.partial_image","partial_image_index":0,"b64_json":"cGFydGlhbA=="}',
        '',
        'data: {"type":"image_generation.completed","b64_json":"ZmluYWw=","size":"1024x1024","quality":"high","output_format":"png"}',
        '',
        'data: [DONE]',
        '',
      ].join('\n')
      return new Response(streamBody, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      })
    })
    const partials: Array<{ image: string; requestIndex?: number }> = []

    const result = await callImageApi({
      settings: createOpenAIImagesSettingsWithModel('test-image-model', {
        streamImages: true,
        streamPartialImages: 1,
      }),
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS, n: 2 },
      inputImageDataUrls: [],
      onPartialImage: (partial: { image: string; requestIndex?: number }) => partials.push(partial),
    } as any)

    expect(fetchMock).toHaveBeenCalledTimes(2)
    for (const [, init] of fetchMock.mock.calls) {
      const body = JSON.parse(String((init as RequestInit).body))
      expect(body.n).toBeUndefined()
      expect(body.stream).toBe(true)
      expect(body.partial_images).toBe(1)
    }
    expect(result.images).toHaveLength(2)
    expect(result.images).toEqual([
      'data:image/png;base64,ZmluYWw=',
      'data:image/png;base64,ZmluYWw=',
    ])
    expect(partials.map((partial) => partial.requestIndex).sort()).toEqual([0, 1])
    expect(partials.map((partial) => partial.image)).toEqual([
      'data:image/png;base64,cGFydGlhbA==',
      'data:image/png;base64,cGFydGlhbA==',
    ])
  })

  it.each(['gpt-image-2', 'gpt-image-2-svip', ...NEW_OPENAI_IMAGE_MODELS])(
    'does not send stream fields for %s Images API requests',
    async (model) => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      data: [{ b64_json: 'aW1hZ2U=' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    await callImageApi({
      settings: createOpenAIImagesSettingsWithModel(model, {
        streamImages: true,
        streamPartialImages: 3,
      }),
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS },
      inputImageDataUrls: [],
    })

    const [, init] = fetchMock.mock.calls[0]
    const body = JSON.parse(String((init as RequestInit).body))
    expect(body.stream).toBeUndefined()
    expect(body.partial_images).toBeUndefined()
    },
  )

  it('routes Gallery GPT-Image-2(VIP) to responses endpoint with gpt-5.5 and image_generation tool', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      output: [{ type: 'image_generation_call', result: 'aW1hZ2U=' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    await callImageApi({
      settings: createOpenAIResponsesSettingsWithModel('gpt-5.5'),
      sourceMode: 'gallery',
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS, size: 'auto', output_format: 'png' },
      inputImageDataUrls: [],
    })

    expect(String(fetchMock.mock.calls[0][0])).toContain('/v1/responses')
    const [, init] = fetchMock.mock.calls[0]
    const body = JSON.parse(String((init as RequestInit).body))
    expect(body.model).toBe('gpt-5.5')
    expect(body.stream).toBeUndefined()
    expect(body.tools?.[0]?.type).toBe('image_generation')
    expect(body.tools?.[0]?.size).toBe('auto')
    expect(body.tools?.[0]?.output_format).toBe('png')
    expect(body.generationConfig).toBeUndefined()
    expect(body.responseModalities).toBeUndefined()
    expect(body.imageConfig).toBeUndefined()
  })

  it('includes a Responses payload shape summary when GPT-Image-2(VIP) returns an unrecognized image result', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      id: 'resp_shape',
      output: [
        { type: 'message', content: [{ type: 'output_text', text: 'done' }] },
        {
          type: 'image_generation_call',
          id: 'ig_shape',
          status: 'completed',
          result: { url: 'https://cdn.example.com/result.png' },
        },
      ],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    await expect(callImageApi({
      settings: createOpenAIResponsesSettingsWithModel('gpt-5.5'),
      sourceMode: 'gallery',
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS },
      inputImageDataUrls: [],
    })).rejects.toThrow(/outputCount=2.*image_generation_call.*keys=url/s)
  })

  it('routes Gallery GPT-Image-2(VIP) image edit to responses endpoint with input_image', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      output: [{ type: 'image_generation_call', result: 'aW1hZ2U=' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    await callImageApi({
      settings: createOpenAIResponsesSettingsWithModel('gpt-5.5'),
      sourceMode: 'gallery',
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS, size: 'auto', output_format: 'png' },
      inputImageDataUrls: ['data:image/png;base64,aW5wdXQ='],
    })

    expect(String(fetchMock.mock.calls[0][0])).toContain('/v1/responses')
    expect(String(fetchMock.mock.calls[0][0])).not.toContain('/v1/images/edits')
    const [, init] = fetchMock.mock.calls[0]
    const body = JSON.parse(String((init as RequestInit).body))
    const content = body.input?.[0]?.content
    expect(Array.isArray(content)).toBe(true)
    expect(content.some((item: any) => item.type === 'input_image')).toBe(true)
    expect(body.tools?.[0]?.type).toBe('image_generation')
    expect(body.tools?.[0]?.output_format).toBe('png')
    expect(body.generationConfig).toBeUndefined()
    expect(body.responseModalities).toBeUndefined()
    expect(body.imageConfig).toBeUndefined()
  })

  it('streams Responses API partial images and resolves the completed response image', async () => {
    const streamBody = [
      'data: {"type":"response.image_generation_call.partial_image","partial_image_index":0,"partial_image_b64":"cGFydGlhbA=="}',
      '',
      'data: {"type":"response.completed","response":{"output":[{"type":"image_generation_call","result":"ZmluYWw=","revised_prompt":"rewritten","size":"1024x1024"}]}}',
      '',
      'data: [DONE]',
      '',
    ].join('\n')
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(streamBody, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    }))
    const partialImages: string[] = []

    const result = await callImageApi({
      settings: {
        ...DEFAULT_SETTINGS,
        apiKey: 'test-key',
        apiMode: 'responses',
        streamImages: true,
        streamPartialImages: 1,
        profiles: DEFAULT_SETTINGS.profiles.map((profile) => ({
          ...profile,
          apiKey: 'test-key',
          apiMode: 'responses',
          streamImages: true,
          streamPartialImages: 1,
        })),
      },
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS },
      inputImageDataUrls: [],
      onPartialImage: (partial: { image: string }) => partialImages.push(partial.image),
    } as any)

    const [, init] = fetchMock.mock.calls[0]
    const body = JSON.parse(String((init as RequestInit).body))
    expect(body.stream).toBe(true)
    expect(body.tools[0].partial_images).toBe(1)
    expect(partialImages).toEqual(['data:image/png;base64,cGFydGlhbA=='])
    expect(result).toMatchObject({
      images: ['data:image/png;base64,ZmluYWw='],
      actualParams: { size: '1024x1024' },
      actualParamsList: [{ size: '1024x1024' }],
      revisedPrompts: ['rewritten'],
    })
  })

  it('parses Responses API image result objects in gallery mode', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      output: [{
        type: 'image_generation_call',
        result: { b64_json: 'ZmluYWw=' },
        size: '1024x1024',
      }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    const result = await callImageApi({
      settings: { ...DEFAULT_SETTINGS, apiKey: 'test-key', apiMode: 'responses' },
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS },
      inputImageDataUrls: [],
    })

    expect(result).toMatchObject({
      images: ['data:image/png;base64,ZmluYWw='],
      actualParams: { size: '1024x1024' },
      actualParamsList: [{ size: '1024x1024' }],
    })
  })

  it('keeps Responses API stream output item images when completed response omits result', async () => {
    const streamBody = [
      'data: {"type":"response.output_item.done","item":{"id":"img-call-1","type":"image_generation_call","status":"generating","action":"generate","result":"ZmluYWw=","size":"1024x1024"},"output_index":0}',
      '',
      'data: {"type":"response.completed","response":{"output":[{"type":"image_generation_call","status":"completed","result":""}]}}',
      '',
      'data: [DONE]',
      '',
    ].join('\n')
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(streamBody, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    }))

    const result = await callImageApi({
      settings: {
        ...DEFAULT_SETTINGS,
        apiKey: 'test-key',
        apiMode: 'responses',
        streamImages: true,
        profiles: DEFAULT_SETTINGS.profiles.map((profile) => ({
          ...profile,
          apiKey: 'test-key',
          apiMode: 'responses',
          streamImages: true,
        })),
      },
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS },
      inputImageDataUrls: [],
    } as any)

    expect(result).toMatchObject({
      images: ['data:image/png;base64,ZmluYWw='],
      actualParams: { size: '1024x1024' },
      actualParamsList: [{ size: '1024x1024' }],
    })
  })

  it('uses the same-origin API proxy path when API proxy is enabled', async () => {
    vi.stubEnv('VITE_API_PROXY_AVAILABLE', 'true')
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      data: [{ b64_json: 'aW1hZ2U=' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    await callImageApi({
      settings: createOpenAIImagesSettings({
        apiProxy: true,
        baseUrl: 'http://api.example.com/v1',
      }),
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS },
      inputImageDataUrls: [],
    })

    expect(fetchMock).toHaveBeenCalledWith(
      '/api-proxy/images/generations',
      expect.objectContaining({ method: 'POST' }),
    )
  })

  it('uses the same-origin API proxy path when API proxy is locked', async () => {
    vi.stubEnv('VITE_API_PROXY_AVAILABLE', 'true')
    vi.stubEnv('VITE_API_PROXY_LOCKED', 'true')
    vi.stubEnv('VITE_DEFAULT_API_URL', 'https://vip.aittco.com/v1')
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      data: [{ b64_json: 'aW1hZ2U=' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    await callImageApi({
      settings: createOpenAIImagesSettings({
        apiProxy: false,
        baseUrl: 'http://api.example.com/v1',
      }),
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS },
      inputImageDataUrls: [],
    })

    expect(fetchMock).toHaveBeenCalledWith(
      '/api-proxy/images/generations',
      expect.objectContaining({ method: 'POST' }),
    )
  })

  it('uses the deployed proxy target path when proxy is locked even if a saved base URL has extra path segments', async () => {
    vi.stubEnv('VITE_API_PROXY_AVAILABLE', 'true')
    vi.stubEnv('VITE_API_PROXY_LOCKED', 'true')
    vi.stubEnv('VITE_DEFAULT_API_URL', 'https://vip.aittco.com/v1')
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      data: [{ b64_json: 'aW1hZ2U=' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    await callImageApi({
      settings: createOpenAIImagesSettings({
        apiProxy: false,
        baseUrl: 'https://m.aittco.com/custom-prefix/v1',
      }),
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS },
      inputImageDataUrls: [],
    })

    expect(fetchMock).toHaveBeenCalledWith(
      '/api-proxy/images/generations',
      expect.objectContaining({ method: 'POST' }),
    )
  })

  it('attaches image request diagnostics when the browser rejects the GPT Images request', async () => {
    vi.stubEnv('VITE_API_PROXY_AVAILABLE', 'true')
    vi.stubEnv('VITE_API_PROXY_LOCKED', 'true')
    vi.stubEnv('VITE_DEFAULT_API_URL', 'https://vip.aittco.com/v1')
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))

    await expect(callImageApi({
      settings: createOpenAIImagesSettings({
        apiProxy: false,
        baseUrl: 'https://m.aittco.com/custom-prefix/v1',
      }),
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS },
      inputImageDataUrls: [],
    })).rejects.toMatchObject({
      rawResponsePayload: expect.stringContaining('"requestUrl": "/api-proxy/images/generations"'),
    })
  })

  it('does not add cache request headers that require extra CORS allow-list entries', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      data: [{ b64_json: 'aW1hZ2U=' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    await callImageApi({
      settings: createOpenAIImagesSettings(),
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS },
      inputImageDataUrls: [],
    })

    const [, init] = fetchMock.mock.calls[0]
    const headers = (init as RequestInit).headers as Record<string, string>
    expect(headers).not.toHaveProperty('Pragma')
    expect(headers).not.toHaveProperty('Cache-Control')
    expect((init as RequestInit).cache).toBe('no-store')
  })

  it('ignores stored API proxy settings when the current deployment has no proxy', async () => {
    vi.stubEnv('VITE_API_PROXY_AVAILABLE', 'false')
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      data: [{ b64_json: 'aW1hZ2U=' }],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))

    await callImageApi({
      settings: createOpenAIImagesSettings({
        apiProxy: true,
        baseUrl: 'http://api.example.com/v1',
      }),
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS },
      inputImageDataUrls: [],
    })

    expect(fetchMock).toHaveBeenCalledWith(
      'http://api.example.com/v1/images/generations',
      expect.objectContaining({ method: 'POST' }),
    )
  })

  it('polls custom async tasks immediately and keeps polling after transient network errors', async () => {
    vi.useFakeTimers()
    const onCustomTaskEnqueued = vi.fn()
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ task_id: 'task-1' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: {
          status: 'SUCCESS',
          data: {
            data: [{ b64_json: 'aW1hZ2U=' }],
          },
        },
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }))

    const promise = callImageApi({
      settings: {
        ...DEFAULT_SETTINGS,
        baseUrl: 'https://api.example.com/v1',
        customProviders: [{
          id: 'custom-async',
          name: 'Custom Async',
          template: 'http-image',
          submit: {
            path: 'images/generations',
            method: 'POST',
            contentType: 'json',
            query: { async: 'true' },
            body: { model: '$profile.model', prompt: '$prompt' },
            taskIdPath: 'task_id',
          },
          poll: {
            path: 'images/tasks/{task_id}',
            method: 'GET',
            intervalSeconds: 1,
            statusPath: 'data.status',
            successValues: ['SUCCESS'],
            failureValues: ['FAILURE'],
            errorPath: 'data.fail_reason',
            result: {
              imageUrlPaths: ['data.data.data.*.url'],
              b64JsonPaths: ['data.data.data.*.b64_json'],
            },
          },
        }],
        profiles: [{
          ...DEFAULT_SETTINGS.profiles[0],
          id: 'profile-custom',
          provider: 'custom-async',
          baseUrl: 'https://api.example.com/v1',
          apiKey: 'test-key',
          model: 'model',
          timeout: 60,
        }],
        activeProfileId: 'profile-custom',
      },
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS },
      inputImageDataUrls: [],
      onCustomTaskEnqueued,
    })

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(onCustomTaskEnqueued).toHaveBeenCalledWith({ taskId: 'task-1' })
    expect(fetchMock.mock.calls[1][0]).toBe('https://api.example.com/v1/images/tasks/task-1')
    await vi.advanceTimersByTimeAsync(1000)

    await expect(promise).resolves.toEqual({
      images: ['data:image/png;base64,aW1hZ2U='],
    })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('does not apply submit timeout to custom async polling after receiving a task id', async () => {
    vi.useFakeTimers()
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ task_id: 'task-1' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { status: 'IN_PROGRESS' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: {
          status: 'SUCCESS',
          data: {
            data: [{ b64_json: 'aW1hZ2U=' }],
          },
        },
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }))

    const promise = callImageApi({
      settings: {
        ...DEFAULT_SETTINGS,
        baseUrl: 'https://api.example.com/v1',
        customProviders: [{
          id: 'custom-async',
          name: 'Custom Async',
          template: 'http-image',
          submit: {
            path: 'images/generations',
            method: 'POST',
            contentType: 'json',
            query: { async: 'true' },
            body: { model: '$profile.model', prompt: '$prompt' },
            taskIdPath: 'task_id',
          },
          poll: {
            path: 'images/tasks/{task_id}',
            method: 'GET',
            intervalSeconds: 5,
            statusPath: 'data.status',
            successValues: ['SUCCESS'],
            failureValues: ['FAILURE'],
            result: {
              b64JsonPaths: ['data.data.data.*.b64_json'],
            },
          },
        }],
        profiles: [{
          ...DEFAULT_SETTINGS.profiles[0],
          id: 'profile-custom',
          provider: 'custom-async',
          baseUrl: 'https://api.example.com/v1',
          apiKey: 'test-key',
          model: 'model',
          timeout: 1,
        }],
        activeProfileId: 'profile-custom',
        timeout: 1,
      },
      prompt: 'prompt',
      params: { ...DEFAULT_PARAMS },
      inputImageDataUrls: [],
    })

    await vi.advanceTimersByTimeAsync(6000)

    await expect(promise).resolves.toEqual({
      images: ['data:image/png;base64,aW1hZ2U='],
    })
  })

  it('uses the workbench balance without a profile, renderer request or fallback on failure', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('unexpected'))
    const queryBalance = vi.fn().mockResolvedValueOnce({ total: 1250, used: 540, remaining: 710 })
      .mockRejectedValueOnce(Error('private body')).mockRejectedValueOnce(Error('NO_CREDENTIAL'))
    const options = { workbench: { queryBalance } }
    await expect(queryApiKeyBalance(options)).resolves.toEqual({
      success: true, total_points: 1250, used_points: 540, remaining_points: 710,
    })
    await expect(queryApiKeyBalance(options)).rejects.toThrow(/^工作台额度查询失败，请检查连接后重试。$/)
    await expect(queryApiKeyBalance(options)).rejects.toThrow('请先连接工作台账户')
    expect(queryBalance.mock.calls).toEqual([[], [], []])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('queries billing endpoints and converts usd to points', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({
        hard_limit_usd: 100,
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        total_usage: 4321,
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }))

    const result = await queryApiKeyBalance({
      settings: {
        ...DEFAULT_SETTINGS,
        apiKey: 'test-key',
      },
    })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    const [subscriptionUrl, usageUrl] = fetchMock.mock.calls.map((call) => String(call[0]))
    expect(subscriptionUrl).toContain('/v1/dashboard/billing/subscription')
    expect(usageUrl).toContain('/v1/dashboard/billing/usage?start_date=2023-01-01&end_date=')
    expect(subscriptionUrl).not.toContain('/v1/v1/')
    expect(usageUrl).not.toContain('/v1/v1/')
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    const yyyy = tomorrow.getFullYear()
    const mm = String(tomorrow.getMonth() + 1).padStart(2, '0')
    const dd = String(tomorrow.getDate()).padStart(2, '0')
    expect(usageUrl).toContain(`end_date=${yyyy}-${mm}-${dd}`)

    const firstInit = fetchMock.mock.calls[0][1] as RequestInit
    expect((firstInit.headers as Record<string, string>).Authorization).toBe('Bearer test-key')
    expect(result).toEqual({
      success: true,
      total_points: 1250,
      used_points: 540,
      remaining_points: 710,
    })
  })

  it('uses the Aittco upstream for billing even when profile baseUrl points to OpenAI', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({
        hard_limit_usd: 10,
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        total_usage_usd: 1,
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }))

    await queryApiKeyBalance({
      settings: {
        ...DEFAULT_SETTINGS,
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'test-key',
        profiles: DEFAULT_SETTINGS.profiles.map((profile) => ({
          ...profile,
          baseUrl: 'https://api.openai.com/v1',
          apiKey: 'test-key',
        })),
      },
    })

    const [subscriptionUrl, usageUrl] = fetchMock.mock.calls.map((call) => String(call[0]))
    expect(subscriptionUrl).toContain('https://vip.aittco.com/v1/dashboard/billing/subscription')
    expect(usageUrl).toContain('https://vip.aittco.com/v1/dashboard/billing/usage?start_date=2023-01-01&end_date=')
    expect(subscriptionUrl).not.toContain('api.openai.com')
    expect(usageUrl).not.toContain('api.openai.com')
  })

  it('keeps remaining points at least zero', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({
        hard_limit_usd: 1,
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        total_usage_usd: 5,
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }))

    const result = await queryApiKeyBalance({
      settings: {
        ...DEFAULT_SETTINGS,
        apiKey: 'test-key',
      },
    })

    expect(result).toEqual({
      success: true,
      total_points: 12,
      used_points: 62,
      remaining_points: 0,
    })
  })

  it('throws a clear error when subscription request fails', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: { message: 'invalid key' },
      }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        total_usage: 100,
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }))

    await expect(queryApiKeyBalance({
      settings: {
        ...DEFAULT_SETTINGS,
        apiKey: 'test-key',
      },
    })).rejects.toThrow(/invalid key/)
  })

  it('throws a clear error when usage request fails', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({
        hard_limit_usd: 2,
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: { message: 'usage denied' },
      }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      }))

    await expect(queryApiKeyBalance({
      settings: {
        ...DEFAULT_SETTINGS,
        apiKey: 'test-key',
      },
    })).rejects.toThrow(/usage denied/)
  })

  it('redacts api key in thrown errors', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('request failed for sk-secret-123'))

    await expect(queryApiKeyBalance({
      settings: {
        ...DEFAULT_SETTINGS,
        apiKey: 'sk-secret-123',
      },
    })).rejects.toThrow('[REDACTED]')

    await expect(queryApiKeyBalance({
      settings: {
        ...DEFAULT_SETTINGS,
        apiKey: 'sk-secret-123',
      },
    })).rejects.not.toThrow('sk-secret-123')
  })
})

describe('bananaModels', () => {
  it.each([
    ['gpt-image-2.6-sunburst', 3.7, '3.7 💎'],
    ['gpt-image-2.6-flare', 3.7, '3.7 💎'],
    ['gpt-image-2.6-sunburst-1k', 1.5, '1.5 💎'],
    ['gpt-image-2.6-flare-1k', 1.5, '1.5 💎'],
    ['Midjourney v8.2-Low', 3, '3 💎/图，12 💎/组'],
    ['Midjourney v8.2-High', 3, '3 💎/图，12 💎/组'],
    ['gemini-3-pro-image-preview', 5, '5.0 💎'],
    ['gpt-image-2.5-sunburst', 3.7, '3.7 💎'],
    ['gpt-image-2.5-sunburst-official', 10, '10.0 💎'],
    ['gpt-image-2.5-sunburst-better', 3.75, '3.75 💎'],
    ['gpt-image-2.5-sunburst-better-4K', 5, '5.0 💎'],
    ['gpt-image-2.5-flare', 3.75, '3.7 💎'],
    ['gpt-image-2', 3.7, '3.7 💎'],
    ['gpt-image-2-better', 3.75, '3.75 💎'],
    ['gpt-image-2-better-4K', 5, '5.0 💎'],
    ['seedream-5-pro', 3.125, '3.1 💎'],
    ['gemini-3.1-flash-image-preview', 2.5, '2.5 💎'],
    ['gemini-3.1-flash-lite-image', 1.25, '1.2 💎'],
    ['gpt-image-2-official', 10, '10.0 💎'],
    ['nano-banana-pro', 5, '5.0 💎'],
  ] as const)('calculates %s static image-model credits', (model, credits, label) => {
    expect(getBananaModelCreditsPerImage(model)).toBe(credits)
    expect(getBananaModelCreditLabel(model)).toBe(label)
  })

  it('formats the Seedream credit label precisely', () => {
    expect(getBananaModelCreditLabel('seedream-5-pro')).toBe('3.1 💎')
  })

  it.each([
    [OFFICIAL_T3_MODEL, 10, 10, 12.5],
    ['nano-banana-pro-better', 7, 7, 9],
    ['gemini-3-pro-image-preview', 5, 5, 5],
    ['nano-banana-pro', 5, 5, 5],
    ['nano-banana-2.1-T3', 6, 6, 8],
    ['nano-banana-2.1-better', 5, 5, 6],
    ['nano-banana-2.1-L', 3.7, 3.7, 3.7],
    ['nano-banana-2.1-V', 3.7, 3.7, 3.7],
  ] as const)('displays the configured 1K, 2K and 4K prices for %s', (model, one, two, four) => {
    expect(['1K', '2K', '4K'].map(size => getBananaModelCreditsPerImage(model, size as '1K' | '2K' | '4K'))).toEqual([one, two, four])
  })

  it('normalizes official T3 aliases and falls back for unknown or unpriced models', () => {
    expect(getBananaModelCreditLabel(' Nano Banana Pro（官方T3） ', '2K')).toBe('10.0 💎')
    expect(getBananaModelCreditsPerImage('unknown-model')).toBeUndefined()
    expect(getBananaModelCreditsPerImage('gpt-5.5')).toBeUndefined()
    expect(getBananaModelCreditLabel('unknown-model')).toBe('价格待配置')
    expect(getBananaModelCreditLabel('gpt-5.5')).toBe('价格待配置')
  })

  it('registers the GPT Image 2.5 and Seedream model capabilities', () => {
    const sunburst = getBananaModelByDisplayName('GPT-Image-2.5 Sunburst')
    const flare = getBananaModelByDisplayName('GPT-Image-2.5 Flare')
    const seedream = getBananaModelByDisplayName('Seedream 5 Pro (1K/2K)')
    const visibleModels = BANANA_GALLERY_MODELS.map((item) => item.model)

    expect(sunburst).toMatchObject({
      model: 'gpt-image-2.5-sunburst',
      providerRoute: 'openai-images',
      supportsReferenceImages: true,
      supportedSizeTiers: ['1K', '2K', '4K'],
    })
    expect(flare).toBeUndefined()
    expect(seedream).toBeUndefined()
    expect(visibleModels).toEqual(expect.arrayContaining([
      'gpt-image-2.5-sunburst',
      'seedream-v5.5',
    ]))
    expect(getBananaSupportedSizeTiers('gpt-image-2.5-sunburst')).toEqual(['1K', '2K', '4K'])
    expect(getBananaSupportedSizeTiers('seedream-5-pro')).toEqual(['1K', '2K'])
    expect(normalizeBananaModelId('GPT Image 2.5 Sunburst')).toBe('gpt-image-2.5-sunburst')
  })

  it('puts the 2.5 Sunburst official max-quality line first and migrates its old name', () => {
    const modelId = 'gpt-image-2.5-sunburst-official'
    const model = getBananaModelByDisplayName('GPT-Image-2.5 Sunburst(官渠，支持max）')
    const visibleModels = BANANA_GALLERY_MODELS.map((item) => item.model)

    expect(model).toMatchObject({
      lineLabel: '官转线路',
      model: modelId,
      providerRoute: 'openai-images',
      supportsReferenceImages: true,
      supportedSizeTiers: ['1K', '2K', '4K'],
    })
    expect(visibleModels.filter(id => id.startsWith('gpt-image-2.5-sunburst'))[0]).toBe(modelId)
    expect(getBananaModelRoute(modelId)).toBe('openai-images')
    expect(normalizeBananaModelId('GPT-Image-2.5 Sunburst(官渠，支持max）')).toBe(modelId)
    expect(getBananaQualityOptions(modelId)).toEqual(['auto', 'low', 'medium', 'high', 'xhigh', 'max'])
    expect(getBananaQualityOptions('gpt-image-2.5-sunburst')).toEqual(['auto', 'low', 'medium', 'high'])
    expect(getBananaQualityOptions('gpt-image-2.5-flare')).toEqual(['auto', 'low', 'medium', 'high'])
  })

  it('keeps retired Nano Banana models available for legacy lookups only', () => {
    const visibleModels = BANANA_GALLERY_MODELS.map((item) => item.model)
    const nanoBanana2 = getBananaModelByDisplayName('Nano Banana 2')
    const nanoBanana2Lite = getBananaModelByDisplayName('Nano Banana 2 Lite')
    const officialGptImage2 = getBananaModelByDisplayName('GPT-Image-2(官转线路，支持高质量4K）')

    expect(nanoBanana2).toBeUndefined()
    expect(nanoBanana2Lite).toBeUndefined()
    expect(officialGptImage2?.model).toBe('gpt-image-2-official')
    expect(officialGptImage2?.providerRoute).toBe('openai-images')
    expect(officialGptImage2?.supportsReferenceImages).toBe(true)
    expect(visibleModels).toContain('gpt-image-2-official')
    expect(getBananaModelRoute('Nano Banana 2')).toBe('gemini-native')
    expect(getBananaModelRoute('gemini-3.1-flash-lite-image')).toBe('gemini-native')
    expect(getBananaModelRoute('gpt-image-2-official')).toBe('openai-images')
  })

  it('migrates the former GPT-Image-2 backup selection to the stable route', () => {
    const model = getBananaModelByDisplayName('GPT-Image-2（备用）')
    expect(model?.model).toBe('gpt-image-2-better')
    expect(model?.providerRoute).toBe('openai-images')
    expect(getBananaModelRoute('gpt-image-2-svip')).toBe('openai-images')
    expect(normalizeBananaModelId('GPT-Image-2(High)')).toBe('gpt-image-2-better')
  })

  it('hides GPT-Image-2 Agent line from visible model list while preserving legacy mapping', () => {
    const model = getBananaModelByDisplayName('GPT-Image-2（Agent线路）')
    expect(model).toBeUndefined()
    expect(getBananaModelRoute('gpt-5.5')).toBe('openai-responses')
    expect(normalizeBananaModelId('GPT-Image-2(VIP)')).toBe('gpt-5.5')
  })

  it('keeps GPT-Image-2(4K线路） mapped to images route', () => {
    const model = getBananaModelByDisplayName('GPT-Image-2(4K线路）')
    expect(model?.model).toBe('gpt-image-2')
    expect(normalizeBananaModelId('GPT-Image-2')).toBe('gpt-image-2')
    expect(getBananaModelRoute('gpt-image-2')).toBe('openai-images')
  })

  it('uses the Agent image model route when deciding which parameter controls to show', () => {
    expect(getActiveBananaModelRouteForMode('agent', 'gpt-image-2', 'gemini-3-pro-image-preview')).toBe('gemini-native')
    expect(getActiveBananaModelRouteForMode('agent', 'gpt-image-2', 'nano-banana-pro-official-t3')).toBe('banana-t3-images')
    expect(getActiveBananaModelRouteForMode('agent', 'gpt-image-2', 'nano-banana-2.1-V')).toBe('visionary-images')
    expect(getActiveBananaModelRouteForMode('agent', 'gemini-3-pro-image-preview', 'gpt-image-2')).toBe('openai-images')
    expect(getActiveBananaModelRouteForMode('gallery', 'gemini-3-pro-image-preview', 'gpt-image-2')).toBe('gemini-native')
  })

  it('uses agentImageModel as the active image parameter model in Agent mode', () => {
    expect(getActiveBananaModelForMode('agent', 'gpt-image-2', 'gemini-3-pro-image-preview')).toBe('gemini-3-pro-image-preview')
    expect(getActiveBananaModelForMode('gallery', 'gemini-3-pro-image-preview', 'gpt-image-2')).toBe('gemini-3-pro-image-preview')
  })

  it('gives the model the remaining width after compact image parameter controls', () => {
    const nanoLayout = 'grid-cols-[minmax(0,1fr)_6.5rem_10rem_4rem]'
    expect(getBananaDesktopParamGridColumnsForMode('agent', 'gpt-image-2', 'gemini-3-pro-image-preview')).toBe(nanoLayout)
    expect(getBananaDesktopParamGridColumnsForMode('agent', 'gpt-image-2', 'nano-banana-pro-official-t3')).toBe(nanoLayout)
    expect(getBananaDesktopParamGridColumnsForMode('gallery', 'nano-banana-pro-official-t3', 'gpt-image-2')).toBe(nanoLayout)
    expect(getBananaDesktopParamGridColumnsForMode('gallery', 'gemini-3-pro-image-preview', 'gpt-image-2')).toBe(nanoLayout)
    expect(getBananaDesktopParamGridColumnsForMode('agent', 'gemini-3-pro-image-preview', 'gpt-image-2')).toBe('grid-cols-[minmax(0,1fr)_6.5rem_5.5rem_4rem]')
    expect(getBananaDesktopParamGridColumnsForMode('gallery', 'gpt-image-2', 'gemini-3-pro-image-preview')).toBe('grid-cols-[minmax(0,1fr)_6.5rem_5.5rem_4.75rem_4rem]')
  })

  it('shows the configured gallery models and hides the legacy GPT Agent line', () => {
    const visibleModels = BANANA_GALLERY_MODELS.map((item) => item.model)
    expect(visibleModels).toEqual([
      'nano-banana-pro-official-t3',
      'nano-banana-pro-better',
      'gemini-3-pro-image-preview',
      'nano-banana-pro',
      'nano-banana-2.1-T3',
      'nano-banana-2.1-better',
      'nano-banana-2.1-L',
      'nano-banana-2.1-V',
      'gemini-nano-banana-3-offical',
      'gemini-nano-banana-3',
      'gpt-image-2.6-sunburst-official',
      'gpt-image-2.6-sunburst-better',
      'gpt-image-2.6-sunburst-better-4K',
      'gpt-image-2.6-sunburst',
      'gpt-image-2.6-sunburst-1k',
      'gpt-image-2.5-sunburst-official',
      'gpt-image-2.5-sunburst-better',
      'gpt-image-2.5-sunburst-better-4K',
      'gpt-image-2.5-sunburst',
      'gpt-image-2-official',
      'gpt-image-2-better',
      'gpt-image-2-better-4K',
      'gpt-image-2',
      'seedream-v5.5',
      'seedream-5.5',
      'Midjourney-全系列',
      'Midjourney-v8.2-Fast',
    ])
    expect(visibleModels).toContain('nano-banana-pro-official-t3')
    expect(visibleModels).not.toContain('gpt-5.5')
  })

  it('uses gpt-6-astra as the default Agent text model', () => {
    expect(AGENT_FIXED_MODEL).toBe('gpt-6-astra')
  })

  it('keeps the discount Nano Banana Pro as the default gallery model', () => {
    const model = getBananaModelByDisplayName('Nano Banana Pro（特价线路）')
    expect(DEFAULT_GALLERY_MODEL).toBe('gemini-3-pro-image-preview')
    expect(model?.model).toBe(DEFAULT_GALLERY_MODEL)
    expect(model?.providerRoute).toBe('gemini-native')
    expect(normalizeBananaModelId('Nano Banana Pro')).toBe(DEFAULT_GALLERY_MODEL)
    expect(normalizeBananaModelId('Nano Banana Pro（优惠线路）')).toBe(DEFAULT_GALLERY_MODEL)
  })

  it('shows stable Nano Banana Pro as a separate visible Visionary line', () => {
    const model = getBananaModelByDisplayName('Nano Banana Pro（稳定线路）')
    const visibleModels = BANANA_GALLERY_MODELS.map((item) => item.model)
    expect(model?.model).toBe('nano-banana-pro')
    expect(model?.providerRoute).toBe('visionary-images')
    expect(model?.supportsReferenceImages).toBe(true)
    expect(visibleModels).toContain('nano-banana-pro')
    expect(normalizeBananaModelId('Nano Banana Pro（备选）')).toBe('nano-banana-pro')
    expect(getActiveBananaModelRouteForMode('agent', 'gpt-image-2', 'nano-banana-pro')).toBe('visionary-images')
  })

  it('maps Nano Banana Pro official T3 display name to the banana T3 images route', () => {
    const model = BANANA_GALLERY_MODELS.find((item) => item.model === 'nano-banana-pro-official-t3')
    expect(model?.model).toBe('nano-banana-pro-official-t3')
    expect(model?.providerRoute).toBe('banana-t3-images')
    expect(getBananaModelRoute('nano-banana-pro-official-t3')).toBe('banana-t3-images')
    expect(normalizeBananaModelId('nano-banana-pro-official-t3')).toBe('nano-banana-pro-official-t3')
  })
})

describe('native Gemini image account', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })
  const nativeImage = {localId:'gallery-task',accountId:'login',signal:new AbortController().signal}
  it('only accepts isolated keyless settings for an Agent image tool and never retries via fetch', async () => {
    const submitImage = vi.fn().mockRejectedValue(Error('STALE_PROFILE'))
    vi.stubGlobal('window', { workbench: { submitImage } })
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('renderer request'))
    const settings = createGeminiSettings('gemini-3-pro-image-preview', { baseUrl: 'https://vip.aittco.com/v1', apiProxy: false })
    const opts = { settings, nativeImage, sourceMode: 'agent' as const, prompt: 'cup', inputImageDataUrls: [], params: { ...DEFAULT_PARAMS, n: 1 } }
    await expect(callImageApi(opts)).rejects.toThrow('配置已变更')
    expect(submitImage).not.toHaveBeenCalled()
    settings.apiKey = ''
    settings.profiles[0].apiKey = ''
    await expect(callImageApi(opts)).rejects.toThrow('账户已变更')
    expect(submitImage).toHaveBeenCalledTimes(1)
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it.each(['gemini-3-pro-image-preview','nano-banana-2.1-L','gemini-nano-banana-3-offical','gemini-nano-banana-3'])(
    'routes %s through IPC without old keys and preserves all output formats',async model=>{
      const submitImage = vi.fn(async (_job:unknown)=>({partial:false,images:[
        {mime:'image/png',b64:'YQ=='},{mime:'image/webp',b64:'Yg=='},
      ]}))
      vi.stubGlobal('window',{workbench:{submitImage}})
      const fetchMock = vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('renderer request'))
      const result = await callImageApi({
        settings:createGeminiSettings(model,{baseUrl:'https://vip.aittco.com/v1'}),nativeImage,sourceMode:'gallery',
        prompt:'river',inputImageDataUrls:['data:image/png;base64,aW5wdXQ='],
        params:{...DEFAULT_PARAMS,n:1,geminiAspectRatio:'16:9',geminiImageSize:'4K',
          nanoBanana3GoogleSearch:true,nanoBanana3ThinkingLevel:'LOW',nanoBanana3LayerDecomposition:true},
      })
      expect(fetchMock).not.toHaveBeenCalled()
      const job=submitImage.mock.calls[0][0]
      expect(JSON.stringify(job)).not.toContain('test-key')
      expect(job).toMatchObject({localId:'gallery-task',accountId:'login',fields:{model,payload:{
        contents:[{parts:[{text:'river'},{inlineData:{mimeType:'image/png',data:'aW5wdXQ='}}]}],
        generationConfig:{imageConfig:{aspectRatio:'16:9',imageSize:'4K'}},
      }}})
      if(model.startsWith('gemini-nano-banana-3')) expect(job).toMatchObject({fields:{payload:{
        tools:[{googleSearch:{}}],layer_decomposition:true,generationConfig:{thinkingConfig:{thinkingLevel:'minimal'}},
      }}})
      else expect(JSON.stringify(job)).not.toContain('googleSearch')
      expect(result.images).toEqual(['data:image/png;base64,YQ==','data:image/webp;base64,Yg=='])
      expect(result.actualParamsList).toHaveLength(2)
      expect(result.actualParams).toMatchObject({geminiImageSize:'4K',geminiOutputPixels:'5504x3072'})
    })
  it('does not silently discard a mask or fall back to a renderer call',async()=>{
    const submitImage=vi.fn()
    vi.stubGlobal('window',{workbench:{submitImage}})
    await expect(callImageApi({settings:createGeminiSettings('gemini-3-pro-image-preview',{baseUrl:'https://vip.aittco.com'}),
      nativeImage,sourceMode:'gallery',prompt:'river',inputImageDataUrls:[],maskDataUrl:'data:image/png;base64,YQ==',
      params:{...DEFAULT_PARAMS,n:1}})).rejects.toThrow(/遮罩/)
    expect(submitImage).not.toHaveBeenCalled()
  })
})

describe('workbench Banana Images accounts', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })
  const nativeImage = {localId:'gallery-task',accountId:'login',signal:new AbortController().signal}
  const reference = 'data:image/png;base64,YQ=='
  it.each(['nano-banana-pro-official-t3','nano-banana-pro-better','nano-banana-2.1-T3',
    'nano-banana-2.1-better','nano-banana-pro','nano-banana-2.1-V'])(
    'submits the selected %s line with a compact request and no renderer credentials', async model=>{
      const submitImage = vi.fn(async()=>({partial:false,images:[{mime:'image/webp',b64:'Yg=='}]}))
      vi.stubGlobal('window',{workbench:{submitImage}})
      const fetchMock = vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('renderer request'))
      const result = await callImageApi({
        settings:createGeminiSettings(model,{baseUrl:'https://vip.aittco.com/v1'}),nativeImage,sourceMode:'gallery',
        prompt:'river',inputImageDataUrls:[reference],
        params:{...DEFAULT_PARAMS,n:1,geminiAspectRatio:'9:16',geminiImageSize:'4K'},
      })
      expect(fetchMock).not.toHaveBeenCalled()
      expect(submitImage).toHaveBeenCalledWith({localId:'gallery-task',accountId:'login',
        fields:{model,prompt:'river',tier:'4K',ratio:'9:16',images:[reference]}})
      expect(result.images).toEqual(['data:image/webp;base64,Yg=='])
      expect(result.actualParamsList).toEqual([{geminiAspectRatio:'9:16',geminiImageSize:'4K',geminiOutputPixels:'3072x5504'}])
    })
  it.each(['nano-banana-2.1-T3','nano-banana-2.1-V'])('blocks masks and excess references on %s before dispatch', async model=>{
    const submitImage=vi.fn()
    vi.stubGlobal('window',{workbench:{submitImage}})
    const opts={settings:createGeminiSettings(model,{baseUrl:'https://vip.aittco.com'}),nativeImage,sourceMode:'gallery' as const,
      prompt:'river',params:{...DEFAULT_PARAMS,n:1},inputImageDataUrls:[reference]}
    await expect(callImageApi({...opts,maskDataUrl:reference})).rejects.toThrow(/遮罩/)
    await expect(callImageApi({...opts,inputImageDataUrls:Array(17).fill(reference)})).rejects.toThrow(/参考图/)
    expect(submitImage).not.toHaveBeenCalled()
  })
})
