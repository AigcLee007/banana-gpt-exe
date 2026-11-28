import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildApiUrl, normalizeDevProxyConfig } from './devProxy'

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
