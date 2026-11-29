import { describe, expect, it } from 'vitest'
import { formatSavedApiError } from './apiErrors'
import { getApiErrorMessage } from './imageApiShared'

describe('actionable API errors', () => {
  it('explains 413 and keeps the code without showing the gateway HTML', async () => {
    const message = await getApiErrorMessage(new Response('<html>413 Content Too Large</html>', { status: 413 }))
    expect(message).toContain('参考图过大')
    expect(message).toContain('恢复参考图')
    expect(message).toContain('点击「压缩」')
    expect(message).toContain('HTTP 413')
    expect(message).not.toContain('<html>')
  })

  it('preserves the useful plain-text proxy failure and gives context for old code-only errors', async () => {
    const message = await getApiErrorMessage(new Response('API 地址解析失败', { status: 502 }))
    expect(message).toContain('API 地址解析失败')
    expect(message).toContain('HTTP 502')
    expect(formatSavedApiError('请求失败：HTTP 401')).toContain('检查 API Key')
    expect(formatSavedApiError('HTTP 429')).toContain('请求过于频繁')
    expect(formatSavedApiError('已停止生成。')).toBe('已停止生成。')
  })

  it('shows field validation details without echoing the request data', async () => {
    const message = await getApiErrorMessage(Response.json({
      detail: [{ msg: '参考图数量超限', input: 'request-data-placeholder' }],
    }, { status: 422 }))
    expect(message).toContain('参考图数量超限')
    expect(message).not.toContain('request-data-placeholder')
  })
})
