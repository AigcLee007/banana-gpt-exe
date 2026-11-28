import { parseImageModelCatalog, type ImageModelCatalog } from '../../shared/imageModelCatalog.mjs'

export interface AdminSession { authenticated: boolean; configured: boolean; csrfToken?: string }
export interface AdminState {
  draft: ImageModelCatalog
  draftVersion: number
  published: ImageModelCatalog
  publishedRevision: number
  history: { revision: number; at: string }[]
}
export class AdminApiError extends Error {
  status: number
  constructor(message: string, status: number) { super(message); this.status = status }
}
const unavailable = '管理服务暂时无法连接。请确认本地管理服务已启动后重试。'
export async function adminRequest<T>(path: string, method = 'GET', payload?: unknown, csrfToken?: string): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/model-admin-api/${path}`, {
      method, credentials: 'same-origin', cache: 'no-store',
      headers: { Accept: 'application/json', ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }), ...(csrfToken ? { 'X-Model-Catalog-CSRF': csrfToken } : {}) },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    })
  } catch { throw new AdminApiError(unavailable, 0) }
  let value: unknown
  try { value = await response.json() } catch { throw new AdminApiError(unavailable, response.status) }
  if (!response.ok) {
    const detail = value && typeof value === 'object' && 'error' in value && typeof value.error === 'string' ? value.error : '操作失败，请稍后重试。'
    if (response.status === 409) throw new AdminApiError(`版本冲突：服务器上的目录已更新。你的修改已保留，可载入服务器最新版本后重新编辑。${detail}`, 409)
    throw new AdminApiError(response.status >= 500 ? unavailable : detail, response.status)
  }
  return value as T
}
export function validateAdminState(value: AdminState): AdminState {
  const draft = parseImageModelCatalog(value?.draft)
  const published = parseImageModelCatalog(value?.published)
  if (!draft || !published || !Number.isInteger(value.draftVersion) || !Number.isInteger(value.publishedRevision) || !Array.isArray(value.history) || value.history.some(item => !Number.isInteger(item.revision) || typeof item.at !== 'string')) {
    throw new AdminApiError('管理服务返回的目录格式无效，请重试连接。', 0)
  }
  return { ...value, draft, published }
}
