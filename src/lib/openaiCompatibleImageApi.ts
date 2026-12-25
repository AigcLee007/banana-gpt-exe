import { isWorkbenchBananaImages, isWorkbenchGemini, sendNativeImage } from './nativeImage'
import { DEFAULT_STREAM_PARTIAL_IMAGES, type ApiProfile, type CustomProviderDefinition, type CustomProviderPollMapping, type CustomProviderResultMapping, type CustomProviderSubmitMapping, type ImageApiResponse, type ImageResponseItem, type ResponsesApiResponse, type ResponsesOutputItem, type TaskParams } from '../types'
import { dataUrlToBlob, imageDataUrlToPngBlob, maskDataUrlToPngBlob } from './canvasImage'
import { getBananaModelRoute, getBananaRequestModel, getGeminiPluginPrefix, isBananaT3ImagesModel, isGeminiNativeModel, isNanoBanana3Model, isVisionaryImagesModel, normalizeBananaModelId } from './bananaModels'
import { getImageReferenceLimit } from './midjourneyModels'
import { buildApiUrl, isApiProxyAvailable, isApiProxyLocked, readClientDevProxyConfig, shouldUseApiProxy } from './devProxy'
import { desktopApiFetch } from './desktopApiFetch'
import { hasVisionaryResultProxy, isVisionaryResultUrl, visionaryResultProxyPath } from './visionaryResult'
import { buildSeedream55Request, buildSeedream55VisionaryRequest, isSeedream55FamilyModel, isSeedream55VisionaryModel, Seedream55VisionaryTimeoutError } from './seedream55'
import { getGeminiOutputPixels, normalizeGeminiAspectRatio, normalizeGeminiImageSize } from './geminiImageSizing'
import { isVectorOrAnimatedFormat } from './imageModels'
import {
  applyGptImage26Params,
  assertImageInputPayloadSize,
  assertMaskEditFileSize,
  type CallApiOptions,
  type CallApiResult,
  fetchImageUrlAsDataUrl,
  getApiErrorMessage,
  getDataUrlDecodedByteSize,
  getDataUrlEncodedByteSize,
  isDataUrl,
  isHttpUrl,
  mergeActualParams,
  MIME_MAP,
  normalizeBase64Image,
  pickActualParams,
} from './imageApiShared'

const PROMPT_REWRITE_GUARD_PREFIX = 'Use the following text as the complete prompt. Do not rewrite it:'

function getDebugPathname(url: string): string {
  try {
    return new URL(url, 'https://local.invalid').pathname
  } catch {
    return url
  }
}

function getStreamPartialImages(profile: ApiProfile): number {
  return profile.streamPartialImages ?? DEFAULT_STREAM_PARTIAL_IMAGES
}

function appendQuery(path: string, query?: Record<string, string>): string {
  if (!query || !Object.keys(query).length) return path
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) params.set(key, value)
  return `${path}${path.includes('?') ? '&' : '?'}${params.toString()}`
}

function createOpenAICompatiblePaths(customProvider?: CustomProviderDefinition | null) {
  return {
    generationPath: 'images/generations',
    editPath: 'images/edits',
  }
}

function normalizeOutputFormat(format: string): TaskParams['output_format'] {
  const normalized = format.toLowerCase()
  if (normalized === 'jpeg' || normalized === 'webp' || normalized === 'gif' || normalized === 'svg') return normalized
  return 'png'
}

function isGptImage2Model(model: string): boolean {
  return getBananaModelRoute(model) === 'openai-images'
}

function shouldEnableImagesStreaming(profile: ApiProfile): boolean {
  // GPT-Image-2 on many OpenAI-compatible relays expects non-streaming JSON responses
  // for Images API; forcing stream can return SSE content that proxy layers fail to parse.
  return Boolean(profile.streamImages) && !isGptImage2Model(profile.model)
}

function getByPath(source: unknown, path: string | undefined): unknown {
  if (!path) return source
  return path.split('.').filter(Boolean).reduce<unknown>((current, key) => {
    if (current == null) return undefined
    if (/^\d+$/.test(key) && Array.isArray(current)) return current[Number(key)]
    if (typeof current === 'object') return (current as Record<string, unknown>)[key]
    return undefined
  }, source)
}

function getAllByPath(source: unknown, path: string | undefined): unknown[] {
  if (!path) return [source]
  const parts = path.split('.').filter(Boolean)
  let current: unknown[] = [source]

  for (const key of parts) {
    const next: unknown[] = []
    for (const item of current) {
      if (item == null) continue
      if (key === '*') {
        if (Array.isArray(item)) next.push(...item)
        else if (typeof item === 'object') next.push(...Object.values(item as Record<string, unknown>))
        continue
      }
      if (/^\d+$/.test(key) && Array.isArray(item)) {
        next.push(item[Number(key)])
        continue
      }
      if (typeof item === 'object') next.push((item as Record<string, unknown>)[key])
    }
    current = next
  }

  return current.flatMap((item) => Array.isArray(item) ? item : [item]).filter((item) => item != null)
}

function getGeminiApiBaseUrl(profile: ApiProfile, proxyConfig: ReturnType<typeof readClientDevProxyConfig>, useApiProxy: boolean) {
  if (useApiProxy) return proxyConfig?.prefix ?? '/api-proxy'
  const raw = profile.baseUrl.trim() || 'https://vip.aittco.com'
  const withProtocol = /^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(raw) ? raw : `https://${raw}`
  try {
    const url = new URL(withProtocol)
    const segments = url.pathname.split('/').filter(Boolean)
    const v1Index = segments.findIndex((segment) => segment === 'v1' || segment === 'v1beta')
    const keptSegments = v1Index >= 0 ? segments.slice(0, v1Index) : segments
    const pathname = keptSegments.length ? `/${keptSegments.join('/')}` : ''
    return `${url.origin}${pathname}`.replace(/\/+$/, '')
  } catch {
    return raw.replace(/\/(?:v1|v1beta)\/?$/, '').replace(/\/+$/, '')
  }
}

function resolveGeminiRequestSpec(params: TaskParams) {
  const aspectRatio = normalizeGeminiAspectRatio(params.geminiAspectRatio ?? params.size)
  const imageSize = normalizeGeminiImageSize(params.geminiImageSize)
  return {
    aspectRatio,
    imageSize,
    outputPixels: getGeminiOutputPixels(aspectRatio, imageSize),
  }
}

function buildGeminiGenerateContentPayload(opts: CallApiOptions, profile: ApiProfile): Record<string, unknown> {
  const parts: Array<Record<string, unknown>> = [{ text: opts.prompt }]
  for (const dataUrl of opts.inputImageDataUrls) {
    const [meta, data] = dataUrl.split(',')
    if (!data) continue
    const mimeType = meta.match(/data:([^;]+);base64/i)?.[1] || 'image/png'
    parts.push({
      inlineData: { mimeType, data },
    })
  }

  const imageConfig = resolveGeminiRequestSpec(opts.params)
  const payload: Record<string, unknown> = {
    contents: [{ parts }],
    generationConfig: {
      responseModalities: ['IMAGE'],
      imageConfig: {
        aspectRatio: imageConfig.aspectRatio,
        imageSize: imageConfig.imageSize,
      },
    },
  }

  if (isNanoBanana3Model(profile.model)) {
    if (opts.params.nanoBanana3ThinkingLevel) {
      const upstreamThinkingLevel = {
        LOW: 'minimal',
        MEDIUM: 'medium',
        HIGH: 'high',
      }[opts.params.nanoBanana3ThinkingLevel]
      ;(payload.generationConfig as Record<string, unknown>).thinkingConfig = {
        thinkingLevel: upstreamThinkingLevel,
      }
    }
    if (opts.params.nanoBanana3GoogleSearch) payload.tools = [{ googleSearch: {} }]
    if (opts.params.nanoBanana3TransparentBackground) {
      payload.transparentBackground = true
      payload.background = 'transparent'
    }
    if (opts.params.nanoBanana3LayerDecomposition && imageConfig.imageSize !== '8K') {
      payload.layer_decomposition = true
      payload.layer_decomposition_options = {}
    }
  }

  return payload
}

function collectGeminiImageResults(source: unknown, output: string[] = [], seen = new Set<unknown>()) {
  if (source == null) return output
  if (typeof source === 'string') {
    if (isDataUrl(source) || isHttpUrl(source)) output.push(source)
    return output
  }
  if (typeof source !== 'object') return output
  if (seen.has(source)) return output
  seen.add(source)

  const record = source as Record<string, unknown>
  const inlineData = (record.inlineData ?? record.inline_data) as Record<string, unknown> | undefined
  if (inlineData && typeof inlineData === 'object' && typeof inlineData.data === 'string') {
    const imageData = inlineData.data.trim()
    const mimeType = typeof inlineData.mimeType === 'string'
      ? inlineData.mimeType
      : typeof inlineData.mime_type === 'string'
        ? inlineData.mime_type
        : 'image/png'
    if (imageData) output.push(isHttpUrl(imageData) || isDataUrl(imageData) ? imageData : normalizeBase64Image(imageData, mimeType))
  }

  const fileData = (record.fileData ?? record.file_data) as Record<string, unknown> | undefined
  const fileUri = fileData && typeof (fileData.fileUri ?? fileData.file_uri) === 'string'
    ? String(fileData.fileUri ?? fileData.file_uri)
    : ''
  if (fileUri && (isHttpUrl(fileUri) || isDataUrl(fileUri))) output.push(fileUri)

  for (const value of Object.values(record)) {
    if (Array.isArray(value)) value.forEach((item) => collectGeminiImageResults(item, output, seen))
    else collectGeminiImageResults(value, output, seen)
  }
  return output
}

function normalizeGeminiImageResult(payload: unknown): CallApiResult {
  const images = Array.from(new Set(collectGeminiImageResults(payload)))
  if (!images.length) {
    const err = new Error('Gemini 接口没有返回可识别的图片数据')
    ;(err as any).rawResponsePayload = JSON.stringify(payload, null, 2)
    throw err
  }
  const rawImageUrls = images.filter(isHttpUrl)
  const actualParams = mergeActualParams(pickActualParams(payload))
  return {
    images,
    actualParams,
    actualParamsList: images.map(() => actualParams),
    revisedPrompts: images.map(() => undefined),
    ...(rawImageUrls.length ? { rawImageUrls } : {}),
  }
}

async function callGeminiNativeGenerateContent(opts: CallApiOptions, profile: ApiProfile): Promise<CallApiResult> {
  if (isNanoBanana3Model(profile.model) && opts.maskDataUrl) {
    throw new Error('Nano Banana 3 线路不支持遮罩编辑，请改用参考图生成')
  }
  const proxyConfig = readClientDevProxyConfig()
  const useApiProxy = shouldUseApiProxy(profile.apiProxy, proxyConfig)
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), profile.timeout * 1000)
  const requestSpec = resolveGeminiRequestSpec(opts.params)
  const requestModel = getBananaRequestModel(profile.model, requestSpec.imageSize)
  const pluginPrefix = getGeminiPluginPrefix(profile.model)
  const baseUrl = getGeminiApiBaseUrl(profile, proxyConfig, useApiProxy)
  const pluginPath = pluginPrefix ? `/${pluginPrefix}` : ''
  const endpointUrl = `${baseUrl}${pluginPath}/v1beta/models/${encodeURIComponent(requestModel)}:generateContent`
  const urlWithKey = appendQuery(endpointUrl, pluginPrefix ? undefined : { key: profile.apiKey.trim() })

  try {
    if (import.meta.env.DEV) {
      console.debug('[gemini payload]', {
        model: requestModel,
        'imageConfig.aspectRatio': requestSpec.aspectRatio,
        'imageConfig.imageSize': requestSpec.imageSize,
        expectedPixels: requestSpec.outputPixels,
        pathname: getDebugPathname(urlWithKey),
        hasInputImages: opts.inputImageDataUrls.length > 0,
      })
    }
    assertImageInputPayloadSize(
      opts.inputImageDataUrls.reduce((sum, dataUrl) => sum + getDataUrlEncodedByteSize(dataUrl), 0) +
        (opts.maskDataUrl ? getDataUrlEncodedByteSize(opts.maskDataUrl) : 0),
    )

    const response = await desktopApiFetch(urlWithKey, {
      method: 'POST',
      headers: {
        ...createRequestHeaders(profile),
        'Content-Type': 'application/json',
      },
      cache: 'no-store',
      body: JSON.stringify(buildGeminiGenerateContentPayload(opts, profile)),
      signal: controller.signal,
    }, profile.baseUrl)

    if (!response.ok) {
      throw new Error(await getApiErrorMessage(response))
    }

    const result = normalizeGeminiImageResult(await response.json())
    const actualParams = mergeActualParams(result.actualParams, {
      geminiAspectRatio: requestSpec.aspectRatio,
      geminiImageSize: requestSpec.imageSize,
      geminiOutputPixels: requestSpec.outputPixels,
    })
    return {
      ...result,
      actualParams,
      actualParamsList: result.images.map(() => actualParams),
    }
  } finally {
    clearTimeout(timeoutId)
  }
}

async function normalizeBananaT3InputImages(inputImages: string[], signal: AbortSignal): Promise<string[]> {
  return Promise.all(inputImages.map((image) => {
    if (!isHttpUrl(image)) return Promise.resolve(image)
    return fetchImageUrlAsDataUrl(visionaryResultProxyPath(image) ?? `/download-proxy?url=${encodeURIComponent(image)}`, 'image/png', signal)
  }))
}

function buildBananaT3ImagesPayload(opts: CallApiOptions, requestModel: string, requestSpec: ReturnType<typeof resolveGeminiRequestSpec>, inputImages: string[]): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    model: requestModel,
    prompt: opts.prompt,
    aspect_ratio: requestSpec.aspectRatio,
    aspectRatio: requestSpec.aspectRatio,
    imageSize: requestSpec.imageSize,
    size: requestSpec.outputPixels,
    n: 1,
  }

  if (inputImages.length > 0) {
    payload.image = inputImages[0]
    payload.images = inputImages
    payload.reference_image = inputImages[0]
    payload.reference_images = inputImages
  }

  return payload
}

async function callGeminiNativeGenerateContentConcurrent(opts: CallApiOptions, profile: ApiProfile, n: number): Promise<CallApiResult> {
  const singleOpts = {
    ...opts,
    params: {
      ...opts.params,
      n: 1,
    },
  }
  const results = await Promise.allSettled(
    Array.from({ length: n }).map(() => callGeminiNativeGenerateContent(singleOpts, profile)),
  )
  const successfulResults = results
    .filter((result): result is PromiseFulfilledResult<CallApiResult> => result.status === 'fulfilled')
    .map((result) => result.value)

  if (successfulResults.length === 0) {
    const firstError = results.find((result): result is PromiseRejectedResult => result.status === 'rejected')
    if (firstError) throw firstError.reason
    throw new Error('所有并发请求均失败')
  }

  const images = successfulResults.flatMap((result) => result.images)
  const actualParamsList = successfulResults.flatMap((result) =>
    result.actualParamsList?.length ? result.actualParamsList : result.images.map(() => result.actualParams),
  )
  const revisedPrompts = successfulResults.flatMap((result) =>
    result.revisedPrompts?.length ? result.revisedPrompts : result.images.map(() => undefined),
  )
  const rawImageUrls = successfulResults.flatMap((result) => result.rawImageUrls ?? [])
  const actualParams = mergeActualParams(
    successfulResults[0]?.actualParams ?? {},
    { n: images.length },
  )

  return { images, actualParams, actualParamsList, revisedPrompts, ...(rawImageUrls.length ? { rawImageUrls } : {}) }
}

function buildVisionaryImagesPayload(opts: CallApiOptions, profile: ApiProfile, requestModel: string, requestSpec: ReturnType<typeof resolveGeminiRequestSpec>) {
  if (!opts.prompt.trim() || opts.prompt.length > 32768) throw new Error('稳定线路的提示词须为 1–32768 个字符')
  if (opts.maskDataUrl) throw new Error('稳定线路的图片编辑使用参考图，请移除遮罩')
  const images = opts.inputImageDataUrls
  const limit = getImageReferenceLimit(profile.model)
  if (images.length > limit) throw new Error(`稳定线路最多支持 ${limit} 张参考图`)
  for (const image of images) {
    if (isDataUrl(image)) {
      if (!/^data:image\/[^;,]+;base64,/i.test(image)) throw new Error('稳定线路的参考图须为图片 Base64 或 HTTPS 地址')
      if (getDataUrlDecodedByteSize(image) > 20 * 1024 * 1024) throw new Error('稳定线路的单张参考图不能超过 20 MiB')
    } else if (!/^https:\/\//i.test(image)) {
      throw new Error('稳定线路的参考图须为图片 Base64 或 HTTPS 地址')
    }
  }
  return {
    model: requestModel,
    prompt: opts.prompt,
    size: requestSpec.aspectRatio,
    resolution: requestSpec.imageSize,
    ...(images.length ? { images } : {}),
  }
}

async function callBananaImages(opts: CallApiOptions, profile: ApiProfile): Promise<CallApiResult> {
  const proxyConfig = readClientDevProxyConfig()
  const useApiProxy = shouldUseApiProxy(profile.apiProxy, proxyConfig)
  const requestSpec = resolveGeminiRequestSpec(opts.params)
  const requestModel = getBananaRequestModel(profile.model, requestSpec.imageSize)
  const visionary = isVisionaryImagesModel(profile.model)
  const visionaryPayload = visionary ? buildVisionaryImagesPayload(opts, profile, requestModel, requestSpec) : null
  const path = visionaryPayload?.images?.length ? 'images/edits' : 'images/generations'
  const requestUrl = buildApiUrl(profile.baseUrl, path, proxyConfig, useApiProxy)
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), profile.timeout * 1000)

  try {
    if (import.meta.env.DEV) {
      console.debug('[banana images payload]', {
        model: requestModel,
        aspect_ratio: requestSpec.aspectRatio,
        size: requestSpec.outputPixels,
        imageSize: requestSpec.imageSize,
        expectedPixels: requestSpec.outputPixels,
        pathname: getDebugPathname(requestUrl),
        hasInputImages: opts.inputImageDataUrls.length > 0,
      })
    }
    const inputImageDataUrls = visionary ? opts.inputImageDataUrls : await normalizeBananaT3InputImages(opts.inputImageDataUrls, controller.signal)
    assertImageInputPayloadSize(
      inputImageDataUrls.reduce((sum, dataUrl) => sum + getDataUrlEncodedByteSize(dataUrl), 0) +
        (opts.maskDataUrl ? getDataUrlEncodedByteSize(opts.maskDataUrl) : 0),
    )

    const response = await desktopApiFetch(requestUrl, {
      method: 'POST',
      headers: {
        ...createRequestHeaders(profile),
        'Content-Type': 'application/json',
      },
      cache: 'no-store',
      body: JSON.stringify(visionaryPayload ?? buildBananaT3ImagesPayload(opts, requestModel, requestSpec, inputImageDataUrls)),
      signal: controller.signal,
    }, profile.baseUrl)

    if (!response.ok) {
      if (visionary && [408, 504, 524].includes(response.status)) throw new Error(`稳定线路等待结果超时，请先在 New API 查询原任务，避免重复生成和扣费（HTTP ${response.status}）`)
      throw new Error(await getApiErrorMessage(response))
    }

    const result = await parseImagesApiResponse(await response.json() as ImageApiResponse, MIME_MAP[opts.params.output_format], controller.signal, visionary)
    const images = visionary && hasVisionaryResultProxy() ? await Promise.all(result.images.map(async image => {
      const path = visionaryResultProxyPath(image)
      if (!path) return image
      try {
        return await fetchImageUrlAsDataUrl(path, 'image/png', AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]))
      } catch {
        // Keep the result available for a later download attempt without creating another task.
        return path
      }
    })) : result.images
    const rawImageUrls = visionary ? result.rawImageUrls?.filter(url => !isVisionaryResultUrl(url)) : result.rawImageUrls
    const actualParams = mergeActualParams(result.actualParams, {
      geminiAspectRatio: requestSpec.aspectRatio,
      geminiImageSize: requestSpec.imageSize,
      geminiOutputPixels: requestSpec.outputPixels,
    })
    return {
      ...result,
      images,
      ...(rawImageUrls?.length ? { rawImageUrls } : { rawImageUrls: undefined }),
      actualParams,
      actualParamsList: images.map(() => actualParams),
    }
  } catch (error) {
    if (visionary && controller.signal.aborted) throw new Error('稳定线路等待结果超时，请先在 New API 查询原任务，避免重复生成和扣费')
    throw error
  } finally {
    clearTimeout(timeoutId)
  }
}

async function callBananaImagesConcurrent(opts: CallApiOptions, profile: ApiProfile, n: number): Promise<CallApiResult> {
  const singleOpts = {
    ...opts,
    params: {
      ...opts.params,
      n: 1,
    },
  }
  const results = await Promise.allSettled(
    Array.from({ length: n }).map(() => callBananaImages(singleOpts, profile)),
  )
  const successfulResults = results
    .filter((result): result is PromiseFulfilledResult<CallApiResult> => result.status === 'fulfilled')
    .map((result) => result.value)

  if (successfulResults.length === 0) {
    const firstError = results.find((result): result is PromiseRejectedResult => result.status === 'rejected')
    if (firstError) throw firstError.reason
    throw new Error('所有并发请求均失败')
  }

  const images = successfulResults.flatMap((result) => result.images)
  const actualParamsList = successfulResults.flatMap((result) =>
    result.actualParamsList?.length ? result.actualParamsList : result.images.map(() => result.actualParams),
  )
  const revisedPrompts = successfulResults.flatMap((result) =>
    result.revisedPrompts?.length ? result.revisedPrompts : result.images.map(() => undefined),
  )
  const rawImageUrls = successfulResults.flatMap((result) => result.rawImageUrls ?? [])
  const actualParams = mergeActualParams(
    successfulResults[0]?.actualParams ?? {},
    { n: images.length },
  )

  return { images, actualParams, actualParamsList, revisedPrompts, ...(rawImageUrls.length ? { rawImageUrls } : {}) }
}

function normalizeImageApiPayload(value: unknown): ImageApiResponse {
  if (Array.isArray(value)) return { data: value as ImageApiResponse['data'] }
  if (value && typeof value === 'object') return value as ImageApiResponse
  return { data: [] }
}

function createRequestHeaders(profile: ApiProfile): Record<string, string> {
  return {
    Authorization: `Bearer ${profile.apiKey.trim()}`,
  }
}

function attachImageRequestDiagnostics(err: unknown, details: Record<string, unknown>): never {
  if (err instanceof Error) {
    const diagnosticPayload = {
      kind: 'image_request_fetch_error',
      errorName: err.name,
      errorMessage: err.message,
      ...details,
    }
    ;(err as any).rawResponsePayload = JSON.stringify(diagnosticPayload, null, 2)
    throw err
  }
  throw err
}

function isEventStreamResponse(response: Response): boolean {
  return response.headers.get('Content-Type')?.toLowerCase().includes('text/event-stream') ?? false
}

function isRecordValue(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function getStringValue(source: Record<string, unknown>, key: string): string | undefined {
  const value = source[key]
  return typeof value === 'string' && value.trim() ? value : undefined
}

function getNumberValue(source: Record<string, unknown>, key: string): number | undefined {
  const value = source[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function getStreamEventErrorMessage(event: Record<string, unknown>): string | null {
  const error = event.error
  if (isRecordValue(error)) {
    const message = getStringValue(error, 'message')
    if (message) return message
  }
  if (typeof error === 'string' && error.trim()) return error

  const type = getStringValue(event, 'type')
  if (type?.endsWith('.failed')) {
    return getStringValue(event, 'message') ?? '流式请求失败'
  }
  return null
}

function parseServerSentEventBlock(block: string): string | null {
  const dataLines: string[] = []
  for (const line of block.split(/\r?\n/)) {
    if (!line || line.startsWith(':')) continue
    if (!line.startsWith('data:')) continue
    dataLines.push(line.slice(5).replace(/^ /, ''))
  }

  const data = dataLines.join('\n').trim()
  if (!data || data === '[DONE]') return null
  return data
}

async function readJsonServerSentEvents(response: Response, onEvent: (event: Record<string, unknown>) => void | Promise<void>): Promise<void> {
  if (!response.body) throw new Error('接口未返回可读取的流式响应')

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  const processBlock = async (block: string) => {
    const data = parseServerSentEventBlock(block)
    if (!data) return

    let event: unknown
    try {
      event = JSON.parse(data)
    } catch {
      throw new Error('流式响应包含无法解析的 JSON 事件')
    }
    if (!isRecordValue(event)) return

    const errorMessage = getStreamEventErrorMessage(event)
    if (errorMessage) throw new Error(errorMessage)

    await onEvent(event)
  }

  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    let separatorIndex = buffer.search(/\r?\n\r?\n/)
    while (separatorIndex >= 0) {
      const block = buffer.slice(0, separatorIndex)
      const separator = buffer.match(/\r?\n\r?\n/)?.[0] ?? '\n\n'
      buffer = buffer.slice(separatorIndex + separator.length)
      await processBlock(block)
      separatorIndex = buffer.search(/\r?\n\r?\n/)
    }
  }

  buffer += decoder.decode()
  if (buffer.trim()) await processBlock(buffer)
}

function createResponsesImageTool(
  params: TaskParams,
  isEdit: boolean,
  profile: ApiProfile,
  includePartialImages: boolean,
  maskDataUrl?: string,
): Record<string, unknown> {
  const tool: Record<string, unknown> = {
    type: 'image_generation',
    action: isEdit ? 'edit' : 'generate',
    size: params.size,
    output_format: params.output_format,
    moderation: params.moderation,
  }
  if (profile.imageGenerationModel?.trim()) tool.model = normalizeBananaModelId(profile.imageGenerationModel)
  applyGptImage26Params(tool, params, profile)

  if (includePartialImages) {
    tool.partial_images = getStreamPartialImages(profile)
  }

  if (!profile.codexCli) {
    tool.quality = params.quality
  }

  if ((params.output_format === 'jpeg' || params.output_format === 'webp') && params.output_compression != null) {
    tool.output_compression = params.output_compression
  }

  if (maskDataUrl) {
    tool.input_image_mask = {
      image_url: maskDataUrl,
    }
  }

  return tool
}

function createResponsesInput(prompt: string, inputImageDataUrls: string[]): unknown {
  const text = `${PROMPT_REWRITE_GUARD_PREFIX}\n${prompt}`
  if (!inputImageDataUrls.length) return text

  return [
    {
      role: 'user',
      content: [
        { type: 'input_text', text },
        ...inputImageDataUrls.map((dataUrl) => ({
          type: 'input_image',
          image_url: dataUrl,
        })),
      ],
    },
  ]
}

function parseResponsesImageResults(payload: ResponsesApiResponse, fallbackMime: string): Array<{
  image: string
  actualParams?: Partial<TaskParams>
  revisedPrompt?: string
}> {
  const output = payload.output
  if (!Array.isArray(output) || !output.length) {
    const err = new Error('接口未返回图片数据')
    ;(err as any).rawResponsePayload = JSON.stringify(payload, null, 2)
    throw err
  }

  const results: Array<{ image: string; actualParams?: Partial<TaskParams>; revisedPrompt?: string }> = []

  for (const item of output) {
    if (item?.type !== 'image_generation_call') continue

    const b64 = getResponsesImageResultBase64(item.result)
    if (b64) {
      results.push({
        image: normalizeBase64Image(b64, fallbackMime),
        actualParams: mergeActualParams(pickActualParams(item)),
        revisedPrompt: typeof item.revised_prompt === 'string' ? item.revised_prompt : undefined,
      })
    }
  }

  if (!results.length) {
    logUnrecognizedResponsesImagePayload('responses.parseResponsesImageResults', payload)
    const err = new Error(`接口没有返回可识别的图片数据，请查看原始响应内容确认服务商实际返回的数据结构。如果使用的是中转或兼容接口，建议创建并使用「自定义服务商」配置。\n\n${formatResponsesImagePayloadShape(payload)}`)
    ;(err as any).rawResponsePayload = JSON.stringify(payload, null, 2)
    throw err
  }

  return results
}

function getResponsesImageResultBase64(result: ResponsesOutputItem['result']): string | undefined {
  const b64 = typeof result === 'string'
    ? result
    : result && typeof result === 'object'
    ? typeof result.b64_json === 'string'
      ? result.b64_json
      : typeof result.base64 === 'string'
      ? result.base64
      : typeof result.image === 'string'
      ? result.image
      : typeof result.data === 'string'
      ? result.data
      : ''
    : ''

  return b64.trim() ? b64 : undefined
}

function getImageResultShape(result: ResponsesOutputItem['result']): Record<string, unknown> {
  if (typeof result === 'string') {
    return {
      kind: 'string',
      length: result.length,
      looksDataUrl: isDataUrl(result),
      looksHttpUrl: isHttpUrl(result),
    }
  }
  if (result && typeof result === 'object') {
    const record = result as Record<string, unknown>
    return {
      kind: 'object',
      keys: Object.keys(record),
      b64_jsonLength: typeof record.b64_json === 'string' ? record.b64_json.length : undefined,
      base64Length: typeof record.base64 === 'string' ? record.base64.length : undefined,
      imageLength: typeof record.image === 'string' ? record.image.length : undefined,
      dataLength: typeof record.data === 'string' ? record.data.length : undefined,
      url: typeof record.url === 'string' ? record.url.slice(0, 160) : undefined,
    }
  }
  return { kind: result == null ? 'nullish' : typeof result }
}

function logUnrecognizedResponsesImagePayload(context: string, payload: ResponsesApiResponse) {
  if (!import.meta.env.DEV) return
  console.debug('[responses image parse miss]', getResponsesImagePayloadShape(context, payload))
}

function getResponsesImagePayloadShape(context: string, payload: ResponsesApiResponse) {
  return {
    context,
    id: payload.id,
    outputCount: Array.isArray(payload.output) ? payload.output.length : undefined,
    outputTypes: Array.isArray(payload.output)
      ? payload.output.map((item) => ({
          type: item?.type,
          status: item?.status,
          id: typeof item?.id === 'string' ? item.id : undefined,
          result: item?.type === 'image_generation_call' ? getImageResultShape(item.result) : undefined,
          contentTypes: Array.isArray(item?.content) ? item.content.map((part) => part?.type) : undefined,
        }))
      : undefined,
    topLevelKeys: Object.keys(payload as Record<string, unknown>),
  }
}

function formatResponsesImagePayloadShape(payload: ResponsesApiResponse): string {
  const shape = getResponsesImagePayloadShape('responses.parseResponsesImageResults', payload)
  const outputItems = Array.isArray(shape.outputTypes)
    ? shape.outputTypes.map((item, index) => {
        const result = item.result as Record<string, unknown> | undefined
        const resultParts = result
          ? [
              result.kind ? `result=${result.kind}` : '',
              Array.isArray(result.keys) ? `keys=${result.keys.join('|')}` : '',
              typeof result.length === 'number' ? `length=${result.length}` : '',
              typeof result.url === 'string' ? `url=${result.url}` : '',
            ].filter(Boolean).join(',')
          : ''
        return `#${index}:${item.type || 'unknown'}${item.status ? `(${item.status})` : ''}${resultParts ? `[${resultParts}]` : ''}`
      }).join('; ')
    : 'none'
  return `Responses payload shape: outputCount=${shape.outputCount ?? 'unknown'}; outputs=${outputItems}`
}

async function parseImagesApiResponse(payload: ImageApiResponse, mime: string, signal?: AbortSignal, keepRemoteUrls = false): Promise<CallApiResult> {
  const data = payload.data
  if (!Array.isArray(data) || !data.length) {
    const err = new Error('接口没有返回图片数据，请查看原始响应内容确认服务商实际返回的数据结构。如果使用的是中转或兼容接口，建议创建并使用「自定义服务商」配置。')
    ;(err as any).rawResponsePayload = JSON.stringify(payload, null, 2)
    throw err
  }

  const images: string[] = []
  const rawImageUrls = data.map((item) => item.url).filter(isHttpUrl)
  const revisedPrompts: Array<string | undefined> = []
  try {
    for (const item of data) {
      const b64 = item.b64_json
      if (b64) {
        images.push(normalizeBase64Image(b64, mime))
        revisedPrompts.push(typeof item.revised_prompt === 'string' ? item.revised_prompt : undefined)
        continue
      }

      if (isHttpUrl(item.url) || isDataUrl(item.url)) {
        images.push(keepRemoteUrls && isHttpUrl(item.url) ? item.url : await fetchImageUrlAsDataUrl(item.url, mime, signal))
        revisedPrompts.push(typeof item.revised_prompt === 'string' ? item.revised_prompt : undefined)
      }
    }
  } catch (err) {
    if (rawImageUrls.length > 0) {
      const actualParams = mergeActualParams(
        pickActualParams(payload),
      )
      return {
        images: rawImageUrls,
        actualParams,
        actualParamsList: rawImageUrls.map(() => actualParams),
        revisedPrompts: rawImageUrls.map((_, index) =>
          typeof data[index]?.revised_prompt === 'string' ? data[index].revised_prompt : undefined,
        ),
        rawImageUrls,
      }
    }
    throw err
  }

  if (!images.length) {
    const err = new Error('接口没有返回可识别的图片数据，请查看原始响应内容确认服务商实际返回的数据结构。如果使用的是中转或兼容接口，建议创建并使用「自定义服务商」配置。')
    ;(err as any).rawResponsePayload = JSON.stringify(payload, null, 2)
    throw err
  }

  const actualParams = mergeActualParams(
    pickActualParams(payload),
  )
  return {
    images,
    actualParams,
    actualParamsList: images.map(() => actualParams),
    revisedPrompts,
    ...(rawImageUrls.length ? { rawImageUrls } : {}),
  }
}

function eventToImageResponseItem(event: Record<string, unknown>): ImageResponseItem {
  return {
    b64_json: getStringValue(event, 'b64_json'),
    revised_prompt: getStringValue(event, 'revised_prompt'),
    size: getStringValue(event, 'size'),
    quality: getStringValue(event, 'quality'),
    output_format: getStringValue(event, 'output_format'),
    output_compression: getNumberValue(event, 'output_compression'),
    moderation: getStringValue(event, 'moderation'),
  }
}

async function parseImagesApiStreamResponse(
  response: Response,
  mime: string,
  onPartialImage?: CallApiOptions['onPartialImage'],
): Promise<CallApiResult> {
  const completedItems: ImageResponseItem[] = []

  await readJsonServerSentEvents(response, (event) => {
    const type = getStringValue(event, 'type')
    if (type === 'image_generation.partial_image' || type === 'image_edit.partial_image') {
      const b64 = getStringValue(event, 'b64_json')
      if (b64) {
        onPartialImage?.({
          image: normalizeBase64Image(b64, mime),
          partialImageIndex: getNumberValue(event, 'partial_image_index'),
        })
      }
      return
    }

    if (type === 'image_generation.completed' || type === 'image_edit.completed') {
      completedItems.push(eventToImageResponseItem(event))
    }
  })

  if (!completedItems.length) {
    throw new Error('流式接口未返回最终图片数据')
  }

  const images = completedItems
    .map((item) => item.b64_json)
    .filter((b64): b64 is string => Boolean(b64))
    .map((b64) => normalizeBase64Image(b64, mime))
  if (!images.length) throw new Error('流式接口未返回可用图片数据')

  const actualParamsList = completedItems.map((item) => mergeActualParams(pickActualParams(item)))
  const actualParams = mergeActualParams(
    actualParamsList[0],
    images.length > 1 ? { n: images.length } : undefined,
  )
  return {
    images,
    actualParams,
    actualParamsList,
    revisedPrompts: completedItems.map((item) => item.revised_prompt),
  }
}

function getResponsesStreamPayload(event: Record<string, unknown>): ResponsesApiResponse | null {
  const response = event.response
  if (isRecordValue(response)) return response as ResponsesApiResponse

  const item = event.item
  if (isRecordValue(item) && item.type === 'image_generation_call') {
    return { output: [item as ResponsesOutputItem] }
  }

  return null
}

async function parseResponsesApiStreamResponse(
  response: Response,
  mime: string,
  onPartialImage?: CallApiOptions['onPartialImage'],
): Promise<CallApiResult> {
  let completedPayload: ResponsesApiResponse | null = null
  const outputItems: ResponsesOutputItem[] = []

  await readJsonServerSentEvents(response, (event) => {
    const type = getStringValue(event, 'type')
    if (type === 'response.image_generation_call.partial_image') {
      const b64 = getStringValue(event, 'partial_image_b64')
      if (b64) {
        onPartialImage?.({
          image: normalizeBase64Image(b64, mime),
          partialImageIndex: getNumberValue(event, 'partial_image_index'),
        })
      }
      return
    }

    const payload = getResponsesStreamPayload(event)
    if (!payload) return

    if (type === 'response.output_item.done' && Array.isArray(payload.output)) {
      outputItems.push(...payload.output)
      return
    }

    completedPayload = payload
  })

  const payload = completedPayload ?? (outputItems.length ? { output: outputItems } : null)
  if (!payload) throw new Error('流式接口未返回最终图片数据')

  let imageResults: ReturnType<typeof parseResponsesImageResults>
  try {
    imageResults = parseResponsesImageResults(payload, mime)
  } catch (err) {
    const collectedImageItems = outputItems.filter((item) => getResponsesImageResultBase64(item.result))
    if (collectedImageItems.length === 0) throw err
    imageResults = parseResponsesImageResults({ output: collectedImageItems }, mime)
  }
  const actualParams = mergeActualParams(imageResults[0]?.actualParams ?? {})
  return {
    images: imageResults.map((result) => result.image),
    actualParams,
    actualParamsList: imageResults.map((result) => mergeActualParams(result.actualParams ?? {})),
    revisedPrompts: imageResults.map((result) => result.revisedPrompt),
  }
}

export async function callOpenAICompatibleImageApi(opts: CallApiOptions, profile: ApiProfile, customProvider?: CustomProviderDefinition | null): Promise<CallApiResult> {
  const resolvedModel = customProvider ? profile.model : normalizeBananaModelId(profile.model)
  const resolvedProfile = { ...profile, model: resolvedModel, ...(isVectorOrAnimatedFormat(opts.params.output_format) ? { streamImages: false } : {}) }

  if (opts.nativeImage && (isWorkbenchGemini(profile.model) || isWorkbenchBananaImages(profile.model))) {
    if (opts.maskDataUrl) throw Error('工作台 Nano Banana 生图不支持遮罩编辑，请改用参考图。')
    const banana = isWorkbenchBananaImages(profile.model)
    const stable = isVisionaryImagesModel(profile.model)
    const matches = banana ? stable || isBananaT3ImagesModel(profile.model) : isGeminiNativeModel(profile.model)
    if (customProvider || !matches || profile.model !== resolvedModel) {
      throw Error('工作台生图线路已变更，未提交。')
    }
    const limit = getImageReferenceLimit(profile.model)
    if (opts.inputImageDataUrls.length > limit) throw Error(`最多支持 ${limit} 张参考图`)
    const bytes = opts.inputImageDataUrls.reduce((sum, url) => sum + getDataUrlEncodedByteSize(url), 0)
    if (bytes > 128 * 1024 * 1024) throw Error('工作台参考图编码后总计不能超过 128 MiB')
    if (stable && opts.inputImageDataUrls.some(url => getDataUrlDecodedByteSize(url) > 20 * 1024 * 1024)) {
      throw Error('稳定线路的单张参考图不能超过 20 MiB')
    }
    if (opts.inputImageDataUrls.some(url => !/^data:image\/(png|jpeg|webp);base64,/i.test(url))) {
      throw Error('请使用 PNG、JPEG 或 WebP 参考图。')
    }
    const spec = resolveGeminiRequestSpec(opts.params)
    const result = await sendNativeImage(opts.nativeImage, banana ? {
      model: profile.model, prompt: opts.prompt, tier: spec.imageSize,
      ratio: spec.aspectRatio, images: opts.inputImageDataUrls,
    } : {
      model: profile.model,
      payload: buildGeminiGenerateContentPayload(opts, profile),
    })
    const actualParams = {geminiAspectRatio:spec.aspectRatio, geminiImageSize:spec.imageSize, geminiOutputPixels:spec.outputPixels}
    return {...result, actualParams, actualParamsList:result.images.map(() => actualParams)}
  }

  if (customProvider) {
    const submit = opts.inputImageDataUrls.length && customProvider.editSubmit ? customProvider.editSubmit : customProvider.submit
    if (opts.params.output_format === 'svg' && opts.params.n > 1 && !submit.taskIdPath) {
      const results = await Promise.allSettled(Array.from({ length: opts.params.n }, () => callCustomHttpImageApi({ ...opts, params: { ...opts.params, n: 1 } }, resolvedProfile, customProvider)))
      const successful = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])
      if (!successful.length) throw (results.find(result => result.status === 'rejected') as PromiseRejectedResult).reason
      return { images: successful.flatMap(result => result.images), actualParamsList: successful.flatMap(result => result.actualParamsList ?? result.images.map(() => result.actualParams)), revisedPrompts: successful.flatMap(result => result.revisedPrompts ?? result.images.map(() => undefined)), rawImageUrls: successful.flatMap(result => result.rawImageUrls ?? []) }
    }
    return callCustomHttpImageApi(opts, resolvedProfile, customProvider)
  }

  if (resolvedProfile.apiMode !== 'responses' && isGeminiNativeModel(resolvedProfile.model)) {
    const n = opts.params.n > 0 ? opts.params.n : 1
    return n > 1
      ? callGeminiNativeGenerateContentConcurrent(opts, resolvedProfile, n)
      : callGeminiNativeGenerateContent(opts, resolvedProfile)
  }

  if (resolvedProfile.apiMode !== 'responses' && (isBananaT3ImagesModel(resolvedProfile.model) || isVisionaryImagesModel(resolvedProfile.model))) {
    const n = opts.params.n > 0 ? opts.params.n : 1
    return n > 1
      ? callBananaImagesConcurrent(opts, resolvedProfile, n)
      : callBananaImages(opts, resolvedProfile)
  }

  if (isSeedream55FamilyModel(resolvedProfile.model)) return callImagesApi(opts, resolvedProfile)

  return resolvedProfile.apiMode === 'responses'
    ? callResponsesImageApi(opts, resolvedProfile)
    : callImagesApi(opts, resolvedProfile)
}

async function callImagesApi(opts: CallApiOptions, profile: ApiProfile, customProvider?: CustomProviderDefinition | null): Promise<CallApiResult> {
  const n = opts.params.n > 0 ? opts.params.n : 1
  if (n > 1) {
    return callImagesApiConcurrent(opts, profile, n, customProvider)
  }

  return callImagesApiSingle(opts, profile, customProvider)
}

async function callImagesApiConcurrent(opts: CallApiOptions, profile: ApiProfile, n: number, customProvider?: CustomProviderDefinition | null): Promise<CallApiResult> {
  const singleOpts = {
    ...opts,
    params: {
      ...opts.params,
      n: 1,
      ...(profile.codexCli ? { quality: 'auto' as const } : {}),
    },
  }
  const results = await Promise.allSettled(
    Array.from({ length: n }).map((_, requestIndex) => callImagesApiSingle({
      ...singleOpts,
      onPartialImage: opts.onPartialImage
        ? (partial) => opts.onPartialImage?.({ ...partial, requestIndex })
        : undefined,
    }, profile, customProvider)),
  )

  const successfulResults = results
    .filter((r): r is PromiseFulfilledResult<CallApiResult> => r.status === 'fulfilled')
    .map((r) => r.value)

  if (successfulResults.length === 0) {
    const firstError = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')
    if (firstError) throw firstError.reason
    throw new Error('所有并发请求均失败')
  }

  const images = successfulResults.flatMap((r) => r.images)
  const actualParamsList = successfulResults.flatMap((r) =>
    r.actualParamsList?.length ? r.actualParamsList : r.images.map(() => r.actualParams),
  )
  const revisedPrompts = successfulResults.flatMap((r) =>
    r.revisedPrompts?.length ? r.revisedPrompts : r.images.map(() => undefined),
  )
  const rawImageUrls = successfulResults.flatMap((r) => r.rawImageUrls ?? [])
  const actualParams = mergeActualParams(
    successfulResults[0]?.actualParams ?? {},
    { n: images.length },
  )

  return { images, actualParams, actualParamsList, revisedPrompts, ...(rawImageUrls.length ? { rawImageUrls } : {}) }
}

async function callSeedream55ImagesSingle(opts: CallApiOptions, profile: ApiProfile): Promise<CallApiResult> {
  const visionary = isSeedream55VisionaryModel(profile.model)
  if (opts.maskDataUrl) throw new Error('Seedream 5.5 不支持局部遮罩，请使用参考图生成')
  const body = visionary
    ? buildSeedream55VisionaryRequest(opts.prompt, opts.params, opts.inputImageDataUrls, Boolean(profile.responseFormatB64Json))
    : buildSeedream55Request(opts.prompt, opts.params.size, opts.inputImageDataUrls, Boolean(profile.responseFormatB64Json))
  if (opts.nativeImage) return sendNativeImage(opts.nativeImage, body)
  const proxyConfig = readClientDevProxyConfig()
  const path = visionary && opts.inputImageDataUrls.length ? 'images/edits' : 'images/generations'
  const requestUrl = buildApiUrl(profile.baseUrl, path, proxyConfig, shouldUseApiProxy(profile.apiProxy, proxyConfig))
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), profile.timeout * 1000)
  try {
    const response = await desktopApiFetch(requestUrl, {
      method: 'POST',
      headers: { ...createRequestHeaders(profile), 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify(body),
      signal: controller.signal,
    }, profile.baseUrl)
    if (!response.ok) {
      if (visionary && [408, 504, 524].includes(response.status)) throw new Seedream55VisionaryTimeoutError(response.status)
      throw new Error(await getApiErrorMessage(response))
    }
    return await parseImagesApiResponse(await response.json() as ImageApiResponse, 'image/png', controller.signal, visionary)
  } catch (error) {
    if (visionary && (controller.signal.aborted || (error instanceof Error && ['AbortError', 'TimeoutError'].includes(error.name)))) throw new Seedream55VisionaryTimeoutError()
    throw error
  } finally {
    clearTimeout(timeoutId)
  }
}

async function callImagesApiSingle(opts: CallApiOptions, profile: ApiProfile, customProvider?: CustomProviderDefinition | null): Promise<CallApiResult> {
  if (!customProvider && isSeedream55FamilyModel(profile.model)) return callSeedream55ImagesSingle(opts, profile)
  const { prompt: originalPrompt, params, inputImageDataUrls } = opts
  const prompt = profile.codexCli
    ? `${PROMPT_REWRITE_GUARD_PREFIX}\n${originalPrompt}`
    : originalPrompt
  const isEdit = inputImageDataUrls.length > 0
  const outputFormat = normalizeOutputFormat(params.output_format)
  const mime = MIME_MAP[outputFormat] || 'image/png'
  const proxyConfig = readClientDevProxyConfig()
  const useApiProxy = shouldUseApiProxy(profile.apiProxy, proxyConfig)
  const apiProxyAvailable = isApiProxyAvailable(proxyConfig)
  const apiProxyLocked = isApiProxyLocked(proxyConfig)
  const requestHeaders = opts.nativeImage ? {} : createRequestHeaders(profile)
  const paths = createOpenAICompatiblePaths(customProvider)
  const streamEnabled = shouldEnableImagesStreaming(profile)

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), profile.timeout * 1000)

  try {
    let response: Response

    if (isEdit) {
      const formData = new FormData()
      formData.append('model', profile.model)
      formData.append('prompt', prompt)
      formData.append('size', params.size)
      formData.append('output_format', outputFormat)
      formData.append('moderation', params.moderation)
      const extraParams: Record<string, unknown> = {}
      applyGptImage26Params(extraParams, params, profile)
      for (const [key, value] of Object.entries(extraParams)) formData.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value))
      if (opts.nativeTransparentBackground) formData.append('background', 'transparent')

      if (!profile.codexCli) {
        formData.append('quality', params.quality)
      }

      if ((outputFormat === 'jpeg' || outputFormat === 'webp') && params.output_compression != null) {
        formData.append('output_compression', String(params.output_compression))
      }
      if (params.n > 1) {
        formData.append('n', String(params.n))
      }
      if (profile.responseFormatB64Json) {
        formData.append('response_format', 'b64_json')
      }
      if (streamEnabled) {
        formData.append('stream', 'true')
        formData.append('partial_images', String(getStreamPartialImages(profile)))
      }

      const imageBlobs: Blob[] = []
      for (let i = 0; i < inputImageDataUrls.length; i++) {
        const dataUrl = inputImageDataUrls[i]
        const blob = opts.maskDataUrl && i === 0
          ? await imageDataUrlToPngBlob(dataUrl)
          : await dataUrlToBlob(dataUrl)
        imageBlobs.push(blob)
      }

      const maskBlob = opts.maskDataUrl ? await maskDataUrlToPngBlob(opts.maskDataUrl) : null
      if (opts.maskDataUrl) {
        assertMaskEditFileSize('遮罩主图文件', imageBlobs[0]?.size ?? 0)
        assertMaskEditFileSize('遮罩文件', maskBlob?.size ?? 0)
      }
      assertImageInputPayloadSize(
        imageBlobs.reduce((sum, blob) => sum + blob.size, 0) + (maskBlob?.size ?? 0),
      )

      for (let i = 0; i < imageBlobs.length; i++) {
        const blob = imageBlobs[i]
        const ext = blob.type.split('/')[1] || 'png'
        formData.append('image[]', blob, `input-${i + 1}.${ext}`)
      }

      if (maskBlob) {
        formData.append('mask', maskBlob, 'mask.png')
      }
      if (opts.nativeImage) return await sendNativeImage(opts.nativeImage, formData, opts.onPartialImage)

      if (import.meta.env.DEV) {
        console.debug('[image request]', {
          mode: opts.sourceMode ?? 'gallery',
          route: 'images/edits',
          model: profile.model,
          pathname: getDebugPathname(buildApiUrl(profile.baseUrl, paths.editPath, proxyConfig, useApiProxy)),
          size: params.size,
          quality: profile.codexCli ? undefined : params.quality,
          moderation: params.moderation,
          output_format: outputFormat,
          response_format: profile.responseFormatB64Json ? 'b64_json' : undefined,
          n: params.n > 1 ? params.n : 1,
          imageCount: inputImageDataUrls.length,
          hasMask: Boolean(opts.maskDataUrl),
          hasInputImages: inputImageDataUrls.length > 0,
          stream: streamEnabled,
        })
      }

      const requestUrl = buildApiUrl(profile.baseUrl, paths.editPath, proxyConfig, useApiProxy)
      try {
        response = await desktopApiFetch(requestUrl, {
          method: 'POST',
          headers: requestHeaders,
          cache: 'no-store',
          body: formData,
          signal: controller.signal,
        }, profile.baseUrl)
      } catch (err) {
        attachImageRequestDiagnostics(err, {
          mode: opts.sourceMode ?? 'gallery',
          route: 'images/edits',
          requestUrl,
          model: profile.model,
          baseUrl: profile.baseUrl,
          useApiProxy,
          apiProxy: profile.apiProxy,
          proxyAvailable: apiProxyAvailable,
          proxyLocked: apiProxyLocked,
          size: params.size,
          quality: profile.codexCli ? undefined : params.quality,
          moderation: params.moderation,
          output_format: outputFormat,
          response_format: profile.responseFormatB64Json ? 'b64_json' : undefined,
          n: params.n > 1 ? params.n : 1,
          imageCount: inputImageDataUrls.length,
          hasMask: Boolean(opts.maskDataUrl),
          hasInputImages: inputImageDataUrls.length > 0,
          stream: streamEnabled,
        })
      }
    } else {
      const body: Record<string, unknown> = {
        model: profile.model,
        prompt,
        size: params.size,
        output_format: outputFormat,
        moderation: params.moderation,
      }
      applyGptImage26Params(body, params, profile)
      if (opts.nativeTransparentBackground) body.background = 'transparent'

      if (!profile.codexCli) {
        body.quality = params.quality
      }

      if ((outputFormat === 'jpeg' || outputFormat === 'webp') && params.output_compression != null) {
        body.output_compression = params.output_compression
      }
      if (params.n > 1) {
        body.n = params.n
      }
      if (profile.responseFormatB64Json) {
        body.response_format = 'b64_json'
      }
      if (streamEnabled) {
        body.stream = true
        body.partial_images = getStreamPartialImages(profile)
      }
      if (opts.nativeImage) return await sendNativeImage(opts.nativeImage, body, opts.onPartialImage)

      if (import.meta.env.DEV) {
        console.debug('[image request]', {
          mode: opts.sourceMode ?? 'gallery',
          route: 'images/generations',
          model: profile.model,
          pathname: getDebugPathname(buildApiUrl(profile.baseUrl, paths.generationPath, proxyConfig, useApiProxy)),
          size: params.size,
          quality: profile.codexCli ? undefined : params.quality,
          moderation: params.moderation,
          output_format: outputFormat,
          response_format: profile.responseFormatB64Json ? 'b64_json' : undefined,
          n: params.n > 1 ? params.n : 1,
          hasInputImages: false,
          stream: streamEnabled,
        })
      }

      const requestUrl = buildApiUrl(profile.baseUrl, paths.generationPath, proxyConfig, useApiProxy)
      try {
        response = await desktopApiFetch(requestUrl, {
          method: 'POST',
          headers: {
            ...requestHeaders,
            'Content-Type': 'application/json',
          },
          cache: 'no-store',
          body: JSON.stringify(body),
          signal: controller.signal,
        }, profile.baseUrl)
      } catch (err) {
        attachImageRequestDiagnostics(err, {
          mode: opts.sourceMode ?? 'gallery',
          route: 'images/generations',
          requestUrl,
          model: profile.model,
          baseUrl: profile.baseUrl,
          useApiProxy,
          apiProxy: profile.apiProxy,
          proxyAvailable: apiProxyAvailable,
          proxyLocked: apiProxyLocked,
          size: params.size,
          quality: profile.codexCli ? undefined : params.quality,
          moderation: params.moderation,
          output_format: outputFormat,
          response_format: profile.responseFormatB64Json ? 'b64_json' : undefined,
          n: params.n > 1 ? params.n : 1,
          hasInputImages: false,
          stream: streamEnabled,
        })
      }
    }

    if (!response.ok) {
      const debugResponseText = await response.clone().text().catch(() => '')
      const errorMessage = await getApiErrorMessage(response)
      if (import.meta.env.DEV) {
        console.debug('[image request failed]', {
          mode: opts.sourceMode ?? 'gallery',
          route: isEdit ? 'images/edits' : 'images/generations',
          status: response.status,
          message: errorMessage,
          responseTextPreview: debugResponseText.slice(0, 500),
        })
      }
      throw new Error(errorMessage)
    }

    if (streamEnabled && isEventStreamResponse(response)) {
      return parseImagesApiStreamResponse(response, mime, opts.onPartialImage)
    }

    return parseImagesApiResponse(await response.json() as ImageApiResponse, mime, controller.signal)
  } finally {
    clearTimeout(timeoutId)
  }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'))
      return
    }
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }, { once: true })
  })
}

function getTaskState(payload: unknown, poll: CustomProviderPollMapping): 'success' | 'failure' | 'pending' {
  const status = getByPath(payload, poll.statusPath)
  const statusText = typeof status === 'string' ? status : String(status ?? '')
  if (poll.successValues.includes(statusText)) return 'success'
  if (poll.failureValues.includes(statusText)) return 'failure'
  return 'pending'
}

function isRecoverablePollingError(err: unknown): boolean {
  if (typeof DOMException !== 'undefined' && err instanceof DOMException && err.name === 'AbortError') return true
  const message = err instanceof Error ? err.message : String(err)
  return /abort|network|failed to fetch|fetch failed|load failed|timeout|连接|断开|中断/i.test(message)
}

function isRetryablePollingStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500
}

function buildTaskPath(path: string, taskId: string): string {
  return path
    .replace(/\{task_id\}/g, encodeURIComponent(taskId))
    .replace(/\{taskId\}/g, encodeURIComponent(taskId))
}

function resolveTemplateValue(value: unknown, context: Record<string, unknown>): unknown {
  if (typeof value === 'string' && value.startsWith('$')) {
    return getByPath(context, value.slice(1))
  }
  if (Array.isArray(value)) {
    return value.map((item) => resolveTemplateValue(item, context)).filter((item) => item !== undefined && item !== null)
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => [key, resolveTemplateValue(item, context)] as const)
      .filter(([, item]) => item !== undefined && item !== null && (!Array.isArray(item) || item.length > 0))
    return Object.fromEntries(entries)
  }
  return value
}

function createCustomProviderContext(opts: CallApiOptions, profile: ApiProfile) {
  const extra: Record<string, unknown> = {}
  applyGptImage26Params(extra, opts.params, profile)
  const { complexity: _complexity, frame_count: _frameCount, frame_duration_ms: _duration, ...baseParams } = opts.params
  return {
    profile,
    prompt: opts.prompt,
    params: { ...baseParams, ...extra, ...(opts.nativeTransparentBackground ? { background: 'transparent' } : {}) },
    inputImages: {
      dataUrls: opts.inputImageDataUrls.length ? opts.inputImageDataUrls : undefined,
      count: opts.inputImageDataUrls.length,
    },
    mask: {
      dataUrl: opts.maskDataUrl,
    },
  }
}

function renderQuery(query: Record<string, string> | undefined, context: Record<string, unknown>): Record<string, string> | undefined {
  if (!query) return undefined
  const entries = Object.entries(query)
    .map(([key, value]) => [key, resolveTemplateValue(value, context)] as const)
    .filter(([, value]) => value !== undefined && value !== null && String(value) !== '')
    .map(([key, value]) => [key, String(value)] as const)
  return entries.length ? Object.fromEntries(entries) : undefined
}

async function createCustomMultipartBody(mapping: CustomProviderSubmitMapping, opts: CallApiOptions, context: Record<string, unknown>): Promise<FormData> {
  const formData = new FormData()
  const body = resolveTemplateValue(mapping.body ?? {}, context)
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
      if (value === undefined || value === null) continue
      if (Array.isArray(value)) {
        for (const item of value) formData.append(key, typeof item === 'object' && item !== null ? JSON.stringify(item) : String(item))
      } else {
        formData.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value))
      }
    }
  }

  const needsInputImages = mapping.files?.some((file) => file.source === 'inputImages')
  const needsMask = mapping.files?.some((file) => file.source === 'mask')
  const imageBlobs: Blob[] = []
  if (needsInputImages) {
    for (let i = 0; i < opts.inputImageDataUrls.length; i++) {
      const dataUrl = opts.inputImageDataUrls[i]
      const blob = opts.maskDataUrl && i === 0 ? await imageDataUrlToPngBlob(dataUrl) : await dataUrlToBlob(dataUrl)
      imageBlobs.push(blob)
    }
  }
  const maskBlob = needsMask && opts.maskDataUrl ? await maskDataUrlToPngBlob(opts.maskDataUrl) : null
  if (opts.maskDataUrl && (needsInputImages || needsMask)) {
    assertMaskEditFileSize('遮罩主图文件', imageBlobs[0]?.size ?? 0)
    assertMaskEditFileSize('遮罩文件', maskBlob?.size ?? 0)
  }
  assertImageInputPayloadSize(imageBlobs.reduce((sum, blob) => sum + blob.size, 0) + (maskBlob?.size ?? 0))

  for (const file of mapping.files ?? []) {
    if (file.source === 'inputImages') {
      for (let i = 0; i < imageBlobs.length; i++) {
        const blob = imageBlobs[i]
        const ext = blob.type.split('/')[1] || 'png'
        formData.append(file.field, blob, `input-${i + 1}.${ext}`)
      }
    } else if (file.source === 'mask' && maskBlob) {
      formData.append(file.field, maskBlob, 'mask.png')
    }
  }

  return formData
}

async function extractCustomImages(payload: unknown, result: CustomProviderResultMapping, mime: string, signal?: AbortSignal): Promise<CallApiResult> {
  const images: string[] = []
  const imageUrls = (result.imageUrlPaths ?? []).flatMap((path) =>
    getAllByPath(payload, path).filter((value): value is string => isHttpUrl(value) || isDataUrl(value)),
  )
  const rawImageUrls = imageUrls.filter(isHttpUrl)
  try {
    for (const path of result.b64JsonPaths ?? []) {
      for (const value of getAllByPath(payload, path)) {
        if (typeof value === 'string' && value.trim()) images.push(normalizeBase64Image(value, mime))
      }
    }
    for (const url of imageUrls) {
      images.push(await fetchImageUrlAsDataUrl(url, mime, signal))
    }
  } catch (err) {
    if (rawImageUrls.length > 0 && err instanceof Error) {
      (err as any).rawImageUrls = rawImageUrls
    }
    throw err
  }

  if (!images.length) {
    const err = new Error('接口没有返回可识别的图片数据，请查看原始响应内容确认接口实际返回的数据结构，并根据 API 文档调整「自定义服务商」配置中的结果提取路径。')
    ;(err as any).rawResponsePayload = JSON.stringify(payload, null, 2)
    throw err
  }
  return { images, ...(rawImageUrls.length ? { rawImageUrls } : {}) }
}

async function submitCustomRequest(mapping: CustomProviderSubmitMapping, opts: CallApiOptions, profile: ApiProfile, controller: AbortController): Promise<unknown> {
  const proxyConfig = readClientDevProxyConfig()
  const requestHeaders = createRequestHeaders(profile)
  const context = createCustomProviderContext(opts, profile)
  const method = mapping.method ?? 'POST'
  const contentType = mapping.contentType ?? 'json'
  const path = appendQuery(mapping.path, renderQuery(mapping.query, context))
  const headers: Record<string, string> = { ...requestHeaders }
  let body: BodyInit | undefined

  if (method !== 'GET') {
    if (contentType === 'multipart') {
      const formData = await createCustomMultipartBody(mapping, opts, context)
      if (profile.responseFormatB64Json) {
        formData.append('response_format', 'b64_json')
      }
      body = formData
    } else {
      assertImageInputPayloadSize(
        opts.inputImageDataUrls.reduce((sum, dataUrl) => sum + getDataUrlEncodedByteSize(dataUrl), 0) +
          (opts.maskDataUrl ? getDataUrlEncodedByteSize(opts.maskDataUrl) : 0),
      )
      headers['Content-Type'] = 'application/json'
      const resolved = resolveTemplateValue(mapping.body ?? {}, context)
      if (profile.responseFormatB64Json && resolved && typeof resolved === 'object' && !Array.isArray(resolved)) {
        (resolved as Record<string, unknown>).response_format = 'b64_json'
      }
      body = JSON.stringify(resolved)
    }
  }

  const response = await desktopApiFetch(buildApiUrl(profile.baseUrl, path, proxyConfig, false), {
    method,
    headers,
    cache: 'no-store',
    body,
    signal: controller.signal,
  }, profile.baseUrl)

  if (!response.ok) throw new Error(await getApiErrorMessage(response))
  return response.json()
}

async function pollCustomTaskResult(
  profile: ApiProfile,
  poll: CustomProviderPollMapping,
  taskId: string,
  mime: string,
  signal?: AbortSignal,
): Promise<CallApiResult> {
  const proxyConfig = readClientDevProxyConfig()
  const requestHeaders = createRequestHeaders(profile)
  let isFirstPoll = true

  while (true) {
    if (isFirstPoll) {
      isFirstPoll = false
    } else if (signal) {
      await sleep((poll.intervalSeconds ?? 5) * 1000, signal)
    } else {
      await new Promise((resolve) => setTimeout(resolve, (poll.intervalSeconds ?? 5) * 1000))
    }

    const taskPath = appendQuery(buildTaskPath(poll.path, taskId), poll.query)
    let taskPayload: unknown
    try {
      const taskResponse = await desktopApiFetch(buildApiUrl(profile.baseUrl, taskPath, proxyConfig, false), {
        method: poll.method ?? 'GET',
        headers: requestHeaders,
        cache: 'no-store',
        signal,
      }, profile.baseUrl)

      if (!taskResponse.ok) {
        if (isRetryablePollingStatus(taskResponse.status)) continue
        throw new Error(await getApiErrorMessage(taskResponse))
      }

      taskPayload = await taskResponse.json()
    } catch (err) {
      if (!signal?.aborted && isRecoverablePollingError(err)) continue
      throw err
    }

    const state = getTaskState(taskPayload, poll)
    if (state === 'failure') {
      const message = getByPath(taskPayload, poll.errorPath) || getByPath(taskPayload, 'message') || getByPath(taskPayload, 'data.fail_reason') || getByPath(taskPayload, 'error.message')
      throw new Error(typeof message === 'string' && message.trim() ? message : '异步任务失败')
    }
    if (state === 'success') {
      try {
        return await extractCustomImages(taskPayload, poll.result, mime, signal)
      } catch (err) {
        if (!signal?.aborted && isRecoverablePollingError(err)) continue
        throw err
      }
    }
  }
}

export async function getCustomQueuedImageResult(
  profile: ApiProfile,
  customProvider: CustomProviderDefinition,
  taskId: string,
  params: TaskParams,
): Promise<CallApiResult> {
  if (!customProvider.poll) throw new Error('自定义异步任务缺少 poll 配置')
  const mime = MIME_MAP[params.output_format] || 'image/png'
  return pollCustomTaskResult(profile, customProvider.poll, taskId, mime)
}

async function callCustomHttpImageApi(opts: CallApiOptions, profile: ApiProfile, customProvider: CustomProviderDefinition): Promise<CallApiResult> {
  const { params, inputImageDataUrls } = opts
  const isEdit = inputImageDataUrls.length > 0
  const mime = MIME_MAP[params.output_format] || 'image/png'
  const controller = new AbortController()
  let timeoutId: ReturnType<typeof setTimeout> | null = setTimeout(() => controller.abort(), profile.timeout * 1000)

  try {
    const submitMapping = isEdit && customProvider.editSubmit ? customProvider.editSubmit : customProvider.submit
    const submitPayload = await submitCustomRequest(submitMapping, opts, profile, controller)
    const taskIdValue = submitMapping.taskIdPath ? getByPath(submitPayload, submitMapping.taskIdPath) : undefined
    const taskId = typeof taskIdValue === 'string' ? taskIdValue.trim() : String(taskIdValue ?? '').trim()
    if (submitMapping.taskIdPath && !taskId) {
      const err = new Error('无法从响应中提取异步任务 ID，请查看原始响应内容确认接口实际返回的数据结构，并根据 API 文档调整「自定义服务商」配置中的 taskIdPath。')
      ;(err as any).rawResponsePayload = JSON.stringify(submitPayload, null, 2)
      throw err
    }
    if (!taskId) return extractCustomImages(submitPayload, submitMapping.result ?? {}, mime, controller.signal)
    if (!customProvider.poll) throw new Error('异步接口返回了 task_id，但服务商配置缺少 poll')
    opts.onCustomTaskEnqueued?.({ taskId })
    if (timeoutId) {
      clearTimeout(timeoutId)
      timeoutId = null
    }
    return pollCustomTaskResult(profile, customProvider.poll, taskId, mime, controller.signal)
  } finally {
    if (timeoutId) clearTimeout(timeoutId)
  }
}

async function callResponsesImageApi(opts: CallApiOptions, profile: ApiProfile): Promise<CallApiResult> {
  const n = opts.params.n > 0 ? opts.params.n : 1
  if (n === 1) {
    return callResponsesImageApiSingle(opts, profile)
  }

  const promises = Array.from({ length: n }).map((_, requestIndex) => callResponsesImageApiSingle({
    ...opts,
    onPartialImage: opts.onPartialImage
      ? (partial) => opts.onPartialImage?.({ ...partial, requestIndex })
      : undefined,
  }, profile))
  const results = await Promise.allSettled(promises)
  
  const successfulResults = results
    .filter((r): r is PromiseFulfilledResult<CallApiResult> => r.status === 'fulfilled')
    .map((r) => r.value)

  if (successfulResults.length === 0) {
    const firstError = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')
    if (firstError) throw firstError.reason
    throw new Error('所有并发请求均失败')
  }

  const images = successfulResults.flatMap((r) => r.images)
  const actualParamsList = successfulResults.flatMap((r) =>
    r.actualParamsList?.length ? r.actualParamsList : r.images.map(() => r.actualParams),
  )
  const revisedPrompts = successfulResults.flatMap((r) =>
    r.revisedPrompts?.length ? r.revisedPrompts : r.images.map(() => undefined),
  )
  const rawImageUrls = successfulResults.flatMap((r) => r.rawImageUrls ?? [])
  const actualParams = mergeActualParams(
    successfulResults[0]?.actualParams ?? {},
    images.length === opts.params.n ? { n: opts.params.n } : { n: images.length },
  )

  return { images, actualParams, actualParamsList, revisedPrompts, ...(rawImageUrls.length ? { rawImageUrls } : {}) }
}

async function callResponsesImageApiSingle(opts: CallApiOptions, profile: ApiProfile): Promise<CallApiResult> {
  const { prompt, params, inputImageDataUrls } = opts
  const mime = MIME_MAP[params.output_format] || 'image/png'
  const proxyConfig = readClientDevProxyConfig()
  const useApiProxy = shouldUseApiProxy(profile.apiProxy, proxyConfig)
  const requestHeaders = createRequestHeaders(profile)
  const isGalleryVipResponses = opts.sourceMode === 'gallery' &&
    (normalizeBananaModelId(profile.model) === 'gpt-5.5' || normalizeBananaModelId(profile.model) === 'gpt-5.5-pro') &&
    getBananaModelRoute(profile.model) === 'openai-responses'
  // Gallery VIP uses non-stream responses for compatibility with vip.aittco.com.
  const shouldStreamResponses = Boolean(profile.streamImages) && !isGalleryVipResponses
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), profile.timeout * 1000)

  try {
    if (opts.maskDataUrl) {
      assertMaskEditFileSize('遮罩主图文件', getDataUrlDecodedByteSize(inputImageDataUrls[0] ?? ''))
      assertMaskEditFileSize('遮罩文件', getDataUrlDecodedByteSize(opts.maskDataUrl))
    }
    assertImageInputPayloadSize(
      inputImageDataUrls.reduce((sum, dataUrl) => sum + getDataUrlEncodedByteSize(dataUrl), 0) +
        (opts.maskDataUrl ? getDataUrlEncodedByteSize(opts.maskDataUrl) : 0),
    )

    const body: Record<string, unknown> = {
      model: profile.model,
      input: createResponsesInput(prompt, inputImageDataUrls),
      tools: [createResponsesImageTool(params, inputImageDataUrls.length > 0, profile, shouldStreamResponses, opts.maskDataUrl)],
      tool_choice: 'required',
    }
    if (opts.nativeTransparentBackground) (body.tools as Record<string, unknown>[])[0].background = 'transparent'
    if (shouldStreamResponses) {
      body.stream = true
    }

    if (import.meta.env.DEV && opts.sourceMode === 'gallery') {
      console.debug('[gallery request]', {
        mode: 'gallery',
        route: 'responses',
        model: profile.model,
        pathname: getDebugPathname(buildApiUrl(profile.baseUrl, 'responses', proxyConfig, useApiProxy)),
        size: params.size,
        quality: profile.codexCli ? undefined : params.quality,
        moderation: params.moderation,
        output_format: params.output_format,
        n: params.n > 1 ? params.n : 1,
        hasInputImages: inputImageDataUrls.length > 0,
        stream: shouldStreamResponses,
      })
    }

    const response = await desktopApiFetch(buildApiUrl(profile.baseUrl, 'responses', proxyConfig, useApiProxy), {
      method: 'POST',
      headers: {
        ...requestHeaders,
        'Content-Type': 'application/json',
      },
      cache: 'no-store',
      body: JSON.stringify(body),
      signal: controller.signal,
    }, profile.baseUrl)

    if (!response.ok) {
      const debugResponseText = await response.clone().text().catch(() => '')
      const errorMessage = await getApiErrorMessage(response)
      if (import.meta.env.DEV && opts.sourceMode === 'gallery') {
        console.debug('[gallery request failed]', {
          route: 'responses',
          status: response.status,
          message: errorMessage,
          responseTextPreview: debugResponseText.slice(0, 500),
        })
      }
      throw new Error(errorMessage)
    }

    if (shouldStreamResponses && isEventStreamResponse(response)) {
      return parseResponsesApiStreamResponse(response, mime, opts.onPartialImage)
    }

    const payload = await response.json() as ResponsesApiResponse
    const imageResults = parseResponsesImageResults(payload, mime)
    const actualParams = mergeActualParams(
      imageResults[0]?.actualParams ?? {},
    )
    return {
      images: imageResults.map((result) => result.image),
      actualParams,
      actualParamsList: imageResults.map((result) =>
        mergeActualParams(result.actualParams ?? {}),
      ),
      revisedPrompts: imageResults.map((result) => result.revisedPrompt),
    }
  } finally {
    clearTimeout(timeoutId)
  }
}
