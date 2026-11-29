export const HTTP_ERROR_GUIDANCE: Readonly<Partial<Record<number, string>>> = {
  400: '请求参数有误，请检查提示词、模型参数和参考素材',
  401: '身份验证失败，请检查 API Key 是否正确或已失效',
  402: '账户额度不足或需要付费，请检查余额',
  403: '请求被拒绝，请检查令牌分组、模型权限或代理限制',
  404: '接口或任务不存在，请检查 API 地址、模型或历史任务是否过期',
  405: '接口不支持当前请求方式，请检查 API 地址和线路配置',
  408: '请求超时，若已提交生成，请先检查原任务',
  409: '请求状态冲突，请先检查已有任务的状态',
  410: '任务或下载链接已失效，请检查原任务',
  413: '参考图过大或上传内容总量超限。若输入区已清空，请先恢复参考图，再点击「压缩」或减少张数后重试',
  415: '素材格式不受支持，请换用当前线路支持的格式',
  422: '参数校验失败，请检查图片尺寸、比例和素材数量',
  429: '请求过于频繁或达到并发限制，请降低并发并稍后再试',
  499: '请求已取消或连接已中断，若已提交生成，请先检查原任务',
  500: '服务端处理出错，请稍后再试。若已有任务，请先查看原任务',
  502: '中转或上游服务连接异常，请稍后检查服务状态',
  503: '服务暂时不可用或线路繁忙，请稍后再试',
  504: '中转等待上游超时，请先检查原任务再决定是否重试',
  522: '网关连接服务超时，请稍后检查原任务或服务状态',
  524: '服务已连接但响应超时，请先检查原任务，避免重复提交',
}

function safeDetail(value: string): string {
  const text = value.trim()
  if (!text || /^<|^HTTP\s+\d+$/i.test(text)) return ''
  return text.replace(/https?:\/\/[^\s"'<>]+/gi, '[地址已隐藏]')
    .replace(/data:[^\s"'<>]+;base64,[\da-z+/=]+/gi, '[素材内容已隐藏]')
    .replace(/\b(?:Bearer|Basic)\s+[^\s,;]+/gi, '[凭据已隐藏]')
    .replace(/\b(?:sk|sess)-[a-z\d_-]+/gi, '[凭据已隐藏]')
    .replace(/\s+/g, ' ').slice(0, 280)
}

export function formatHttpApiError(status: number, detail = ''): string {
  const clean = safeDetail(detail)
  const guidance = HTTP_ERROR_GUIDANCE[status] ?? '请求失败，请检查配置或稍后查看服务状态'
  const summary = (status === 402 || status === 403 || status === 429) && /余额不足|insufficient[_ ](?:quota|balance)|quota.*(?:exceed|not enough)/i.test(clean)
    ? '账户或令牌额度不足，请检查余额和可用额度' : guidance
  return `${summary}（HTTP ${status}）${clean && clean !== summary ? `\n服务提示：${clean}` : ''}`
}

export function formatSavedApiError(message: string): string {
  const bare = /^(?:请求失败[：:]\s*)?HTTP\s+([45]\d{2})\s*$/i.exec(message.trim())
  if (bare) return formatHttpApiError(Number(bare[1]))
  if (/^(?:TypeError:\s*)?(?:failed to fetch|fetch failed|load failed|networkerror when attempting to fetch resource\.?|network request failed)$/i.test(message.trim())) {
    return '无法连接服务，请检查网络和代理设置。若已提交生成，请先查看原任务。'
  }
  return message
}

export async function readHttpApiError(response: Response): Promise<string> {
  const raw = await response.text().catch(() => '')
  let detail = raw
  try {
    const payload = JSON.parse(raw)
    detail = [payload?.error?.message, payload?.error, payload?.message, payload?.detail].find(value => typeof value === 'string') ?? ''
    if (!detail && Array.isArray(payload?.detail)) {
      detail = payload.detail.map((item: unknown) => {
        if (typeof item === 'string') return item
        if (!item || typeof item !== 'object') return ''
        const issue = item as Record<string, unknown>
        return [issue.msg, issue.message].find(value => typeof value === 'string') ?? ''
      }).filter(Boolean).join('，')
    }
  } catch { /* Keep useful plain text returned by local and upstream proxies. */ }
  return formatHttpApiError(response.status, detail)
}
