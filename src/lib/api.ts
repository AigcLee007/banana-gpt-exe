import { canUseImageAccount } from './nativeImage'
import { getActiveApiProfile, getCustomProviderDefinition } from './apiProfiles'
import { callFalAiImageApi } from './falAiImageApi'
import { callOpenAICompatibleImageApi } from './openaiCompatibleImageApi'
import { buildApiUrl, readClientDevProxyConfig, shouldUseApiProxy } from './devProxy'
import { readRuntimeEnv } from './runtimeEnv'
import type { AppSettings } from '../types'
import type { WorkbenchBridge } from '../workbench/runtime/contracts'
import type { CallApiOptions, CallApiResult } from './imageApiShared'
import { toApiInputImageDataUrl } from './canvasImage'
import { normalizeParamsForSettings } from './paramCompatibility'
import { getImageGenerationModel, isVectorOrAnimatedFormat, supportsGptImage26Params } from './imageModels'
import { is4KOnlyImageModel, usesGeminiImageParams } from './bananaModels'
import { callMidjourneyImageApi } from './midjourneyImageApi'
import { isMidjourneyModel } from './midjourneyModels'
import { isSeedream55VisionaryModel } from './seedream55'
import { formatSavedApiError, readHttpApiError } from './apiErrors'

export type { CallApiOptions, CallApiResult } from './imageApiShared'
export { normalizeBaseUrl } from './devProxy'

export async function callImageApi(opts: CallApiOptions): Promise<CallApiResult> {
  const profile = getActiveApiProfile(opts.settings)
  const nativeAgentTool = opts.sourceMode === 'agent' && !profile.apiKey && !profile.apiProxy &&
    !opts.settings.apiKey && opts.settings.profiles.length === 1 && !opts.settings.customProviders.length
  if (opts.nativeImage && (!canUseImageAccount(profile) || (opts.sourceMode !== 'gallery' && !nativeAgentTool) || opts.params.n !== 1)) {
    throw Error('工作台生图配置已变更，未提交。')
  }
  if (profile.provider === 'openai' && isMidjourneyModel(profile.model)) {
    return callMidjourneyImageApi(opts, profile)
  }
  if (profile.provider === 'openai' && isSeedream55VisionaryModel(profile.model)) {
    // Validate original inputs before generic GIF/SVG conversion or GPT parameter normalization.
    return callOpenAICompatibleImageApi(opts, profile)
  }
  let params = supportsGptImage26Params(profile) || isVectorOrAnimatedFormat(opts.params.output_format) || is4KOnlyImageModel(getImageGenerationModel(profile))
    ? normalizeParamsForSettings(opts.params, opts.settings, { hasInputImages: opts.inputImageDataUrls.length > 0, agent: opts.sourceMode === 'agent' })
    : opts.params
  if (!supportsGptImage26Params(profile) && !usesGeminiImageParams(profile.model)) {
    params = { ...params, output_format: 'png', output_compression: null, complexity: 'auto' }
  }
  opts = { ...opts, params, inputImageDataUrls: await Promise.all(opts.inputImageDataUrls.map(toApiInputImageDataUrl)) }
  if (profile.provider === 'fal') return callFalAiImageApi(opts, profile)

  return callOpenAICompatibleImageApi(opts, profile, getCustomProviderDefinition(opts.settings, profile.provider))
}

export interface ApiKeyBalanceInfo {
  success: true
  total_points: number
  used_points: number
  remaining_points: number
}

type QueryApiKeyBalanceOptions = {
  settings: AppSettings
  apiKey?: string
} | { workbench: Pick<WorkbenchBridge, 'queryBalance'> }

const POINTS_PER_USD = 12.5
const BALANCE_USAGE_START_DATE = '2023-01-01'

function getTomorrowDateString() {
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  const year = tomorrow.getFullYear()
  const month = String(tomorrow.getMonth() + 1).padStart(2, '0')
  const day = String(tomorrow.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function getBalanceUpstreamBaseUrl() {
  const fromViteAittco = readRuntimeEnv(import.meta.env.VITE_AITTCO_UPSTREAM_URL)
  if (fromViteAittco) return fromViteAittco

  const fromViteUpstream = readRuntimeEnv(import.meta.env.VITE_UPSTREAM_URL)
  if (fromViteUpstream) return fromViteUpstream

  const fromBuildAittco = readRuntimeEnv(typeof __AITTCO_UPSTREAM_URL__ === 'string' ? __AITTCO_UPSTREAM_URL__ : undefined)
  if (fromBuildAittco) return fromBuildAittco

  const fromBuildUpstream = readRuntimeEnv(typeof __UPSTREAM_URL__ === 'string' ? __UPSTREAM_URL__ : undefined)
  if (fromBuildUpstream) return fromBuildUpstream

  return 'https://vip.aittco.com'
}

function ensureNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

function parseTotalQuotaUsd(payload: unknown): number {
  if (!payload || typeof payload !== 'object') return 0
  const record = payload as Record<string, unknown>
  const candidates = [record.hard_limit_usd, record.system_hard_limit_usd, record.soft_limit_usd, record.total_quota_usd]
  for (const item of candidates) {
    const value = ensureNumber(item)
    if (value != null && value >= 0) return value
  }
  return 0
}

function parseUsedAmountUsd(payload: unknown): number {
  if (!payload || typeof payload !== 'object') return 0
  const record = payload as Record<string, unknown>

  const usdCandidates = [record.used_amount_usd, record.total_usage_usd, record.total_amount_usd]
  for (const item of usdCandidates) {
    const value = ensureNumber(item)
    if (value != null && value >= 0) return value
  }

  const centsCandidates = [record.total_usage, record.used_amount, record.total_amount]
  for (const item of centsCandidates) {
    const value = ensureNumber(item)
    if (value != null && value >= 0) return value / 100
  }
  return 0
}

function toPoints(usd: number): number {
  return Math.max(0, Math.floor(usd * POINTS_PER_USD))
}

function redactSecret(text: string, secret: string) {
  if (!secret) return text
  return text.split(secret).join('[REDACTED]')
}

async function fetchBillingJson(url: string, apiKey: string, timeoutSeconds: number, messagePrefix: string) {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), Math.max(1, timeoutSeconds) * 1000)
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
      cache: 'no-store',
      signal: controller.signal,
    })
    if (!response.ok) throw new Error(`${messagePrefix}失败：${await readHttpApiError(response)}`)
    const rawText = await response.text()
    let payload: unknown = null
    try {
      payload = rawText ? JSON.parse(rawText) : null
    } catch {
      payload = rawText
    }

    return payload
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error(`${messagePrefix}失败：请求超时`)
    }
    if (error instanceof Error) {
      throw new Error(redactSecret(formatSavedApiError(error.message), apiKey))
    }
    throw error
  } finally {
    clearTimeout(timeoutId)
  }
}

export async function queryApiKeyBalance(options: QueryApiKeyBalanceOptions): Promise<ApiKeyBalanceInfo> {
  if ('workbench' in options) {
    try {
      const { total, used, remaining } = await options.workbench.queryBalance()
      return { success: true, total_points: total, used_points: used, remaining_points: remaining }
    } catch (error) {
      if (String(error).endsWith('NO_CREDENTIAL')) throw Error('请先连接工作台账户。')
      if (String(error).endsWith('STALE_PROFILE')) throw Error('工作台账户已变化，请重新查询。')
      throw Error('工作台额度查询失败，请检查连接后重试。')
    }
  }
  const profile = getActiveApiProfile(options.settings)
  const apiKey = (options.apiKey ?? profile.apiKey).trim()
  if (!apiKey) throw new Error('请先填写 API Key')

  const proxyConfig = readClientDevProxyConfig()
  const useApiProxy = shouldUseApiProxy(profile.apiProxy, proxyConfig)
  const baseUrl = getBalanceUpstreamBaseUrl()

  const usagePath = `dashboard/billing/usage?start_date=${BALANCE_USAGE_START_DATE}&end_date=${getTomorrowDateString()}`
  const subscriptionUrl = buildApiUrl(baseUrl, 'dashboard/billing/subscription', proxyConfig, useApiProxy)
  const usageUrl = buildApiUrl(baseUrl, usagePath, proxyConfig, useApiProxy)

  const [subscriptionPayload, usagePayload] = await Promise.all([
    fetchBillingJson(subscriptionUrl, apiKey, profile.timeout, '查询总额度'),
    fetchBillingJson(usageUrl, apiKey, profile.timeout, '查询已用额度'),
  ])

  const totalPoints = toPoints(parseTotalQuotaUsd(subscriptionPayload))
  const usedPoints = toPoints(parseUsedAmountUsd(usagePayload))
  const remainingPoints = Math.max(0, totalPoints - usedPoints)

  return {
    success: true,
    total_points: totalPoints,
    used_points: usedPoints,
    remaining_points: remainingPoints,
  }
}
