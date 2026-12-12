import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildApiUrl, normalizeDevProxyConfig } from './devProxy'
import { createMidjourneyProxyMiddleware } from '../../vite.config'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'

describe('buildApiUrl', () => {
  it('keeps Portal relative gateway requests on the same origin', () => {
    expect(buildApiUrl('/gw/v1', 'images/generations')).toBe('/gw/v1/images/generations')
    expect(buildApiUrl('/gw/v1/', 'responses')).toBe('/gw/v1/responses')
    expect(buildApiUrl('/gw/v1', 'videos/job-id')).toBe('/gw/v1/videos/job-id')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('uses the same-origin proxy prefix when API proxy is enabled', () => {
    expect(buildApiUrl('http://api.example.com/v1', 'images/edits', null, true)).toBe(
      '/api-proxy/images/edits',
    )
  })

  it('keeps the v1 segment when the configured API URL does not include it', () => {
    expect(buildApiUrl('http://api.example.com', 'images/generations', null, true)).toBe(
      '/api-proxy/v1/images/generations',
    )
  })

  it('uses a configured proxy prefix when one is available', () => {
    expect(
      buildApiUrl(
        'http://api.example.com/v1',
        'responses',
        {
          enabled: true,
          prefix: '/openai-proxy',
          target: 'http://api.example.com/v1',
          changeOrigin: true,
          secure: false,
        },
        true,
      ),
    ).toBe('/openai-proxy/responses')
  })

  it('uses the configured proxy target to normalize same-origin proxy paths', () => {
    const proxyConfig = normalizeDevProxyConfig({
      enabled: true,
      prefix: '/api-proxy',
      target: 'https://vip.aittco.com/v1',
    })

    expect(buildApiUrl('https://vip.aittco.com', 'images/generations', proxyConfig, true)).toBe(
      '/api-proxy/images/generations',
    )
  })

  it('uses the runtime default API URL to normalize locked Docker proxy paths', () => {
    vi.stubEnv('VITE_DEFAULT_API_URL', 'https://vip.aittco.com/v1')

    expect(buildApiUrl('https://m.aittco.com/custom-prefix/v1', 'images/generations', null, true)).toBe(
      '/api-proxy/images/generations',
    )
  })

  it('uses the runtime default API URL when a saved proxy base URL is missing the v1 segment', () => {
    vi.stubEnv('VITE_DEFAULT_API_URL', 'https://vip.aittco.com/v1')

    expect(buildApiUrl('https://vip.aittco.com', 'images/generations', null, true)).toBe(
      '/api-proxy/images/generations',
    )
  })

  it('uses the configured API URL directly when API proxy is disabled', () => {
    expect(buildApiUrl('http://api.example.com/v1', 'responses', null, false)).toBe(
      'http://api.example.com/v1/responses',
    )
  })
})

describe('Docker API proxy config', () => {
  const nginxConfig = readFileSync(new URL('../../deploy/nginx.conf', import.meta.url), 'utf-8')
  const migrateApiEnvScript = readFileSync(new URL('../../deploy/migrate-api-env.envsh', import.meta.url), 'utf-8')

  it('keeps private catalog service discovery on Docker DNS instead of rotating through public DNS', () => {
    // Nginx rotates between every configured resolver; public DNS cannot resolve model-catalog.
    const resolvers = [...nginxConfig.matchAll(/\bresolver\s+([^;]+);/g)]
      .flatMap(match => match[1].trim().split(/\s+/).filter(token => !token.includes('=')))
    expect([...new Set(resolvers)]).toEqual(['127.0.0.11'])
    expect(nginxConfig).toContain('location ^~ /model-admin-api/')
    expect(nginxConfig).toContain('location = /image-model-catalog.json')
    expect(nginxConfig).toContain('set $model_catalog_admin ${MODEL_CATALOG_ADMIN_URL};')
    expect(nginxConfig).toContain('set $model_catalog_public ${MODEL_CATALOG_ADMIN_URL};')
  })

  it('forwards explicit public catalog version queries to the catalog service', () => {
    expect(nginxConfig).toContain('proxy_pass $model_catalog_public/image-model-catalog.json$is_args$args;')
  })

  it('forwards only the two exact Nano Banana 3 plugin paths to the Gemini relay', () => {
    const route = nginxConfig.match(/location ~ (\S*routek-banana3\S*) \{([\s\S]*?)\n    \}/)
    expect(route).not.toBeNull()
    const allowedPath = new RegExp(route![1])
    for (const path of [
      '/api-proxy/nano-banana/v1beta/models/gemini-nano-banana-3-offical:generateContent',
      '/api-proxy/routek-banana3/v1beta/models/gemini-nano-banana-3:generateContent',
    ]) expect(allowedPath.test(path)).toBe(true)
    for (const path of [
      '/api-proxy/nano-banana/v1beta/models/gemini-nano-banana-3:generateContent',
      '/api-proxy/routek-banana3/v1beta/models/gemini-nano-banana-3-offical:generateContent',
      '/api-proxy/routek-banana3/v1beta/models/gemini-nano-banana-3:streamGenerateContent',
    ]) expect(allowedPath.test(path)).toBe(false)
    expect(route![2]).toContain('if ($request_method != POST) { return 405; }')
    expect(route![2]).toContain('if ($args != "") { return 403; }')
    expect(route![2]).toContain('rewrite ^/api-proxy/(.*)$ /$1 break;')
    expect(route![2]).toContain('proxy_pass https://vip.aittco.com;')
    expect(route![2]).toContain('proxy_set_header Authorization $http_authorization;')
  })

  it('allows proxied billing quota requests as GET-only endpoints', () => {
    expect(nginxConfig).toMatch(/location \/api-proxy\/dashboard\/billing\//)
    expect(nginxConfig).toMatch(/location \/api-proxy\/v1\/dashboard\/billing\//)
    expect(nginxConfig).toMatch(/limit_except GET OPTIONS/)
    expect(nginxConfig).toContain('proxy_pass ${API_PROXY_URL}/dashboard/billing/')
  })

  it('forwards legacy v1 proxy image paths without duplicating the upstream v1 prefix', () => {
    expect(migrateApiEnvScript).toContain('API_PROXY_LEGACY_V1_BASE_URL')
    expect(nginxConfig).toMatch(/location ~ \^\/api-proxy\/v1\/\(images\/generations\|images\/edits\|responses\)\$/)
    expect(nginxConfig).toContain('rewrite ^/api-proxy/v1/(.*)$ /v1/$1 break;')
    expect(nginxConfig).toContain('proxy_pass ${API_PROXY_LEGACY_V1_BASE_URL};')
  })

  it('forwards the user Authorization header through the video proxy', () => {
    expect(nginxConfig).toMatch(/location \^~ \/api-proxy\/v1\/videos/)
    expect(nginxConfig).toContain('rewrite ^/api-proxy/v1/(.*)$ /v1/$1 break;')
    expect(nginxConfig).toContain('proxy_pass ${API_PROXY_LEGACY_V1_BASE_URL};')
    expect(nginxConfig).toContain('proxy_set_header Authorization $http_authorization;')
    expect(nginxConfig).not.toContain('GROK_IMAGINE_VIDEO_API_KEY')
  })
})

describe('native Midjourney development middleware', () => {
  afterEach(() => vi.unstubAllGlobals())
  const config = { enabled: true, prefix: '/custom', target: 'https://api.example.test/v1', changeOrigin: true, secure: true }

  function invoke(url: string, proxyConfig: typeof config | null, authorization = 'Bearer user-key', method = 'GET', body = '') {
    return new Promise<{ status: number; body: string; next: boolean }>((resolve) => {
      const req = Object.assign(Readable.from(body ? [body] : []), { url, method, headers: { authorization } }) as IncomingMessage
      const res = {
        statusCode: 200,
        setHeader: vi.fn(),
        end(body: unknown) { resolve({ status: res.statusCode, body: String(body), next: false }) },
      } as unknown as ServerResponse
      createMidjourneyProxyMiddleware(proxyConfig)(req, res, () => resolve({ status: res.statusCode, body: '', next: true }))
    })
  }

  it.each(['/midjourney-v82/tasks/a', '/mouxihub-midjourney-v82/tasks/a', '/v1/tasks/a/artifacts'])('uses the configured root and authentication for %s', async (path) => {
    const fetchMock = vi.fn(async () => new Response('ok'))
    vi.stubGlobal('fetch', fetchMock)
    expect(await invoke(`/custom${path}`, config)).toMatchObject({ status: 200, body: 'ok', next: false })
    expect(fetchMock).toHaveBeenCalledWith(`https://api.example.test${path}`, expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer user-key' }) }))
  })

  it('intercepts the new route when proxying is disabled', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    expect(await invoke('/custom/mouxihub-midjourney-v82/tasks/a', { ...config, enabled: false })).toMatchObject({ status: 403, next: false })
    expect(await invoke('/api-proxy/mouxihub-midjourney-v82/tasks/a', null)).toMatchObject({ status: 403, next: false })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('forwards one native JSON generation request without adding v1', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response('ok'))
    vi.stubGlobal('fetch', fetchMock)
    const body = JSON.stringify({ model: 'Midjourney-v8.2-Fast', prompt: 'cup', n: 1 })
    expect((await invoke('/custom/mouxihub-midjourney-v82/generations', config, 'Bearer user-key', 'POST', body)).status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.example.test/mouxihub-midjourney-v82/generations')
    expect(await new Response(fetchMock.mock.calls[0][1].body).text()).toBe(body)
  })

  it('rejects native queries and missing auth before calling the upstream', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    expect((await invoke('/custom/mouxihub-midjourney-v82/tasks/a?extra=1', config)).status).toBe(403)
    expect((await invoke('/custom/mouxihub-midjourney-v82/tasks/a', config, '')).status).toBe(401)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(['/v1/mouxihub-midjourney-v82/generations', '/mouxihub-midjourney-v82', '/mouxihub-midjourney-v82/admin'])('rejects unsupported native path %s before the general proxy', async (path) => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    expect(await invoke(`/custom${path}`, config)).toMatchObject({ status: 403, next: false })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('leaves unrelated paths to the other development handlers', async () => {
    expect((await invoke('/custom/v1/images/generations', config)).next).toBe(true)
  })
})
