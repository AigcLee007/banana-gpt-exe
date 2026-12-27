import type { AgentConversation, AgentRound, ApiProfile, AppSettings } from '../types'
import { DEFAULT_SETTINGS } from './apiProfiles'
import { isSiteUrl } from '../workbench/runtime/migrateCredentials'
import type { AgentApiResult } from './agentApi'
import type { TaskProgress, TaskSubmission, WorkbenchBridge } from '../workbench/runtime/contracts'

export const AGENT_INTERRUPTED_MESSAGE = '上次请求已中断'
export class ModelSelectionError extends Error {}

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
  return streamText(signal, onDelta, (bridge, localId, delta) =>
    bridge.submitAgentText({ localId, accountId, model, input }, delta))
}

export function sendTask(job: Omit<TaskSubmission, 'localId'>, signal: AbortSignal,
  onDelta: (text: string) => void, onProgress: (progress: TaskProgress) => void) {
  return streamText(signal, onDelta, (bridge, localId, delta) =>
    bridge.submitTask({ ...job, localId }, delta, onProgress))
}

const taskErrors = new Map([
  ['PROJECT_UNAVAILABLE', '项目目录已失效，请重新选择并核对本机变更。'],
  ['CODE_FILE_UNAVAILABLE', '文件已变化或不可读，请在变更面板重新检查。'],
  ['CODE_WRITE_CONFLICT', '项目内容已变化，请先核对变更再继续。'],
  ['CODEX_UNAVAILABLE', 'Codex 核心未就绪。请检查桌面安装或重新选择可用模型。'],
  ['TOOL_USAGE_UNKNOWN', '无法确认模型用量，已暂停。请先核对本站扣费记录。'],
  ['TOOL_BUDGET', '当前需要总结，模型仍在请求工具。已暂停，未执行额外操作。'],
  ['QUOTA_HOLD_FAILED', '网关未能预扣额度，未自动重发。请核对账户余额、密钥额度和扣费记录后再继续。'],
  ['CHARGE_NOT_CONFIRMED', '已保留进度，未发起新请求。请核对上次费用后再继续。'],
  ['RESUME_PROJECT_CHANGED', '项目目录已变化。请重新打开原项目后继续，或新建任务。'],
  ['AGENT_PRICE', '请为当前模型重新设置本轮预算和单价，再继续。'],
  ['AGENT_BUDGET', '本轮剩余预估预算不足，未发送下一次请求。可调整本轮预算后继续。'],
  ['BAD_TOOL_ARGUMENTS', '工具参数不符合要求，已停止执行。'],
  ['BAD_TOOL_RESULT', '工具结果未通过检查，未继续发送。'],
  ['TOOL_FAILED', '本地工具未能完成，已暂停。'],
  ['CHECKPOINT_FAILED', '执行进度保存失败，已停止。请先核对本站请求记录。'],
  ['TASK_CHANGED', '任务进度已变化，请重新打开任务核对。'],
  ['CONTEXT_LIMIT', '本次内容超过上下文限制，请缩短提问或新建任务。'],
  ['AGENT_CANCELLED', '本地已停止，已发出的请求仍可能计费。'],
  ['AGENT_TASK_SWITCHED', '切换任务后已暂停执行，本轮资料授权已结束。请核对本站记录后再继续。'],
  ['AGENT_INCOMPLETE', '工作台模型回复未完整返回，未自动重发。请先核对本站记录再继续。'],
  ['AGENT_GATEWAY_ERROR', '工作台网关暂不可用（5xx），未自动重发。请先核对本站记录再继续。'],
  ['BAD_AGENT_RESPONSE', '工作台模型返回的内容不符合协议，未自动重发。请先核对本站记录再继续。'],
])
async function streamText(signal: AbortSignal, onDelta: (text: string) => void,
  submit: (bridge: WorkbenchBridge, localId: string, delta: (value: string) => void) => Promise<{ text: string }>): Promise<AgentApiResult> {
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
    const { text } = await submit(bridge, localId, delta => {
      if (!active || signal.aborted) return
      buffer += delta
      if (timer === undefined) timer = setTimeout(flush, 40)
    })
    return { text, images: [], outputItems: [] }
  } catch (error) {
    const code = String(error).split(': ').pop()
    // A local progress report can arrive immediately before the rejected IPC
    // response. Deliver the buffered text before finally clears the frame timer.
    if (buffer && ['AGENT_INCOMPLETE', 'TOOL_BUDGET', 'AGENT_BUDGET', 'TIMEOUT', 'AGENT_RESULT_UNKNOWN',
      'NETWORK_ERROR', 'AGENT_SERVICE_UNAVAILABLE', 'QUOTA_HOLD_FAILED'].includes(code ?? '')) flush()
    if (code === 'CODEX_UNAVAILABLE') throw new ModelSelectionError(taskErrors.get(code))
    if (code && taskErrors.has(code)) throw Error(taskErrors.get(code))
    if (code === 'AGENT_INTERRUPTED') throw Error(AGENT_INTERRUPTED_MESSAGE)
    if (code === 'STALE_PROFILE') throw Error('工作台连接已变更，请核对账户和请求记录后重新选择。')
    if (code === 'MODEL_UNAVAILABLE') throw new ModelSelectionError('当前账户未授权此文本模型，请更换模型。')
    if (code === 'BAD_REQUEST') throw Error('文本格式或长度超限，请缩短内容或新建对话。')
    if (code === 'INSUFFICIENT_BALANCE') throw Error('工作台账户余额不足。')
    if (code === 'UNAUTHORIZED' || code === 'FORBIDDEN') throw new ModelSelectionError('请检查工作台密钥与模型权限。')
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
