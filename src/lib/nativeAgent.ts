import type { AgentConversation, AgentRound, ApiProfile, AppSettings } from '../types'
import { DEFAULT_SETTINGS } from './apiProfiles'
import { isSiteUrl } from '../workbench/runtime/migrateCredentials'
import type { AgentApiResult } from './agentApi'

export const AGENT_INTERRUPTED_MESSAGE = '上次请求已中断'

// The native text path bills the explicit account handle. Build its local
// rendering settings without copying legacy profiles, keys or provider headers.
export function nativeTextSettings(model: AppSettings['agentTextModel']): AppSettings {
  const profile: ApiProfile = {
    id: 'workbench', name: '工作台账户', provider: 'openai', baseUrl: 'https://vip.aittco.com/v1',
    model, apiMode: 'responses', apiKey: '', timeout: DEFAULT_SETTINGS.timeout, apiProxy: false, codexCli: false,
  }
  return { ...DEFAULT_SETTINGS, ...profile, activeProfileId: profile.id, agentTextModel: model,
    customProviders: [], profiles: [profile], agentWebSearch: false }
}

export function canUseAgentAccount(profile: ApiProfile) {
  return typeof window !== 'undefined' && !!window.workbench?.agentAccount && !window.__AAP__?.baseUrl &&
    profile.id !== 'portal-managed' && profile.provider === 'openai' && isSiteUrl(profile.baseUrl)
}

export async function sendAgentText(accountId: string, model: string, conversation: AgentConversation,
  path: AgentRound[], signal: AbortSignal, onDelta: (text: string) => void): Promise<AgentApiResult> {
  const input: { role: 'user' | 'assistant'; content: string }[] = []
  for (const round of path) {
    if (!round.workbenchText) throw Error('请新建工作台文本对话。')
    if (round.status === 'error') continue
    input.push({ role: 'user', content: round.prompt })
    if (round.status === 'done') {
      const answer = conversation.messages.find(item => item.id === round.assistantMessageId && item.role === 'assistant')
      if (!answer?.content.trim()) throw Error('历史回复缺失，请新建对话。')
      input.push({ role: 'assistant', content: answer.content })
    }
  }
  return sendTextInput(accountId, model, input, signal, onDelta)
}

export async function sendTextInput(accountId: string, model: string,
  input: { role: 'user' | 'assistant'; content: string }[], signal: AbortSignal,
  onDelta: (text: string) => void): Promise<AgentApiResult> {
  const bridge = window.workbench
  if (!bridge || signal.aborted) throw Error('工作台连接不可用，未提交。')
  const localId = crypto.randomUUID()
  let active = true
  let buffer = ''
  let timer: ReturnType<typeof setTimeout> | undefined
  function flush() {
    timer = undefined
    if (active && !signal.aborted && buffer) onDelta(buffer)
    buffer = ''
  }
  const stop = () => { void bridge.cancelAgentText(localId).catch(() => {}) }
  signal.addEventListener('abort', stop, { once: true })
  try {
    const { text } = await bridge.submitAgentText({ localId, accountId, model, input }, delta => {
      if (!active || signal.aborted) return
      buffer += delta
      if (timer === undefined) timer = setTimeout(flush, 40)
    })
    return { text, images: [], outputItems: [] }
  } catch (error) {
    const code = String(error).split(': ').pop()
    if (code === 'AGENT_INTERRUPTED') throw Error(AGENT_INTERRUPTED_MESSAGE)
    if (code === 'STALE_PROFILE') throw Error('工作台连接已变更，请核对账户和请求记录后重新选择。')
    if (code === 'MODEL_UNAVAILABLE') throw Error('当前账户未授权此文本模型，请更换模型。')
    if (code === 'BAD_REQUEST') throw Error('文本格式或长度超限，请缩短内容或新建对话。')
    if (code === 'INSUFFICIENT_BALANCE') throw Error('工作台账户余额不足。')
    if (code === 'UNAUTHORIZED' || code === 'FORBIDDEN') throw Error('请检查工作台密钥与模型权限。')
    if (code === 'RATE_LIMITED') throw Error('请求过于频繁，请稍后重试。')
    if (code === 'TIMEOUT') throw Error('工作台文本请求超时，未自动重发。请先核对本站记录，避免重复扣费。')
    if (code === 'AGENT_SERVICE_UNAVAILABLE') throw Error('工作台文本服务暂不可用（503），未自动重发。请先核对本站记录，避免重复扣费。')
    throw Error('未能确认文本请求结果，请先核对本站记录，避免重复扣费。')
  } finally {
    active = false
    clearTimeout(timer)
    signal.removeEventListener('abort', stop)
  }
}
