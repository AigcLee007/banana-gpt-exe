import { configDefaults, defineConfig } from 'vitest/config'
import { uguuUploadMiddleware } from './server/uguuProxy'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'fs'
import { execSync } from 'node:child_process'
import { request } from 'node:https'
import { Readable } from 'node:stream'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { normalizeDevProxyConfig } from './src/lib/devProxy'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { createModelCatalogAdmin } from './server/modelCatalogAdmin.mjs'
const { handleMidjourneyProxy } = createRequire(import.meta.url)('./electron/midjourney-proxy.cjs')
const { handleVisionaryResult } = createRequire(import.meta.url)('./electron/visionary-result.cjs') as {
  handleVisionaryResult: (request: Request, fetchImpl: typeof fetch) => Promise<Response>
}

function visionaryResultMiddleware(req: IncomingMessage, res: ServerResponse, next: () => void) {
  if (!req.url?.startsWith('/image-result/')) return next()
  const controller = new AbortController()
  res.on('close', () => controller.abort())
  void handleVisionaryResult(new Request(`http://localhost${req.url}`, { method: req.method, signal: controller.signal }), fetch).then(response => {
    res.statusCode = response.status
    response.headers.forEach((value, name) => res.setHeader(name, value))
    if (response.body) Readable.fromWeb(response.body as import('node:stream/web').ReadableStream).on('error', () => res.destroy()).pipe(res)
    else res.end()
  }).catch(() => { res.statusCode = 502; res.end() })
}

const pkg = JSON.parse(readFileSync('./package.json', 'utf-8'))
const imageLineCatalogPath = new URL('./src/lib/imageLineCatalog.json', import.meta.url)
const imageModelCatalogPath = new URL('./src/lib/imageModelCatalog.json', import.meta.url)
const buildTime = new Date().toISOString()
const buildId = buildTime
const gitCommit = (() => {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return 'unknown'
  }
})()
const versionManifest = {
  version: pkg.version,
  buildId,
  commit: gitCommit,
  force: true,
  desktop: {
    windowsUrl: '',
    macosUrl: '',
    notes: '',
  },
}

function loadDevProxyConfig() {
  try {
    return normalizeDevProxyConfig(
      JSON.parse(readFileSync('./dev-proxy.config.json', 'utf-8')) as unknown,
    )
  } catch (error) {
    const err = error as NodeJS.ErrnoException
    if (err.code === 'ENOENT') return null
    throw error
  }
}

const DOWNLOAD_PROXY_ALLOWED_HOSTS = new Set([
  'file1.aitohumanize.com',
  'file2.aitohumanize.com',
  'file3.aitohumanize.com',
  'file4.aitohumanize.com',
  'file5.aitohumanize.com',
  'file6.aitohumanize.com',
  'file7.aitohumanize.com',
  'file8.aitohumanize.com',
  'file9.aitohumanize.com',
  'file10.aitohumanize.com',
  'visionary.beer',
])

function readIncomingBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer | string) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)))
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

export function createMidjourneyProxyMiddleware(devProxyConfig: ReturnType<typeof normalizeDevProxyConfig>) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const prefix = devProxyConfig?.prefix ?? '/api-proxy'
    const path = req.url?.startsWith(`${prefix}/`) ? req.url.slice(prefix.length) : ''
    if (!/^\/(?:v1\/)?(?:mouxihub-)?midjourney-v82(?:\/|\?|$)/.test(path) &&
        !path.startsWith('/v1/tasks/')) { next(); return }
    if (!devProxyConfig?.enabled) { res.statusCode = 403; res.end('API proxy disabled'); return }
    void (async () => {
      const body = req.method === 'POST' ? await readIncomingBody(req) : undefined
      const headers = new Headers()
      for (const name of ['authorization', 'content-type', 'range']) { const value = req.headers[name]; if (typeof value === 'string') headers.set(name, value) }
      const response = await handleMidjourneyProxy(new Request(`http://localhost${req.url}`, { method: req.method, headers, ...(body ? { body: new Uint8Array(body) } : {}) }), fetch, devProxyConfig.target, prefix)
      res.statusCode = response.status
      response.headers.forEach((value: string, name: string) => res.setHeader(name, value))
      res.end(Buffer.from(await response.arrayBuffer()))
    })().catch(() => { res.statusCode = 502; res.end('Midjourney proxy failed') })
  }
}

async function proxyVideoRequest(req: IncomingMessage, res: ServerResponse) {
  const authorization = req.headers.authorization?.trim()
  if (!authorization || !/^Bearer\s+\S+$/i.test(authorization)) {
    res.statusCode = 401
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(JSON.stringify({ error: '请先在设置 → API 配置中填写 API Key' }))
    return
  }

  const requestPath = req.url ?? '/api-proxy/v1/videos'
  const upstreamBase = (process.env.API_PROXY_URL || 'https://vip.aittco.com').replace(/\/+$/, '').replace(/\/v1$/i, '')
  const upstreamPath = requestPath.replace(/^\/api-proxy(?=\/)/, '')
  const target = `${upstreamBase}${upstreamPath.startsWith('/v1/') ? upstreamPath : `/v1${upstreamPath}`}`
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readIncomingBody(req)
  const headers: Record<string, string> = { Authorization: authorization }
  const contentType = req.headers['content-type']
  if (typeof contentType === 'string') headers['Content-Type'] = contentType
  const range = req.headers.range
  if (typeof range === 'string') headers.Range = range
  const upstream = await fetch(target, { method: req.method, headers, body: body && body.length ? body as Uint8Array<ArrayBuffer> : undefined })
  res.statusCode = upstream.status
  upstream.headers.forEach((value, name) => {
    if (['connection', 'transfer-encoding', 'content-encoding', 'content-length'].includes(name.toLowerCase())) return
    res.setHeader(name, value)
  })
  const responseBody = Buffer.from(await upstream.arrayBuffer())
  res.setHeader('Content-Length', responseBody.length)
  res.end(responseBody)
}

function isAllowedDownloadProxyUrl(value: string): URL | null {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:') return null
    if (!DOWNLOAD_PROXY_ALLOWED_HOSTS.has(url.hostname)) return null
    return url
  } catch {
    return null
  }
}

function proxyDownloadUrl(targetUrl: URL, req: IncomingMessage, res: ServerResponse, redirectCount = 0) {
  if (redirectCount > 5) {
    res.statusCode = 508
    res.end('Download proxy redirect loop')
    return
  }

  const authorization = targetUrl.hostname === 'visionary.beer' && typeof req.headers.authorization === 'string'
    ? req.headers.authorization
    : undefined
  const upstream = request(targetUrl, {
    method: 'GET',
    headers: authorization ? { Authorization: authorization } : undefined,
  }, (upstreamRes) => {
    const statusCode = upstreamRes.statusCode ?? 502
    const location = upstreamRes.headers.location
    if ([301, 302, 303, 307, 308].includes(statusCode) && location) {
      upstreamRes.resume()
      const redirectedUrl = isAllowedDownloadProxyUrl(new URL(location, targetUrl).toString())
      if (!redirectedUrl) {
        res.statusCode = 403
        res.end('Forbidden redirect')
        return
      }
      proxyDownloadUrl(redirectedUrl, req, res, redirectCount + 1)
      return
    }

    if (statusCode >= 400) {
      upstreamRes.resume()
      res.statusCode = statusCode
      res.end('Download proxy upstream error')
      return
    }

    res.statusCode = 200
    res.setHeader('Content-Type', upstreamRes.headers['content-type'] ?? 'application/octet-stream')
    res.setHeader('Content-Disposition', 'attachment')
    upstreamRes.pipe(res)
  })
  upstream.on('error', () => {
    res.statusCode = 502
    res.end('Download proxy failed')
  })
  upstream.end()
}

export default defineConfig(({ command }) => {
  const devProxyConfig = command === 'serve' ? loadDevProxyConfig() : null

  return {
    plugins: [
      {
        name: 'office-notices',
        generateBundle() {
          for (const [name, file] of Object.entries({
            'pdfjs': 'pdfjs-dist/LICENSE', 'adobe-cmaps': 'pdfjs-dist/cmaps/LICENSE',
            'pptxgenjs': 'pptxgenjs/LICENSE', 'jszip': 'jszip/LICENSE.markdown',
          })) this.emitFile({ type:'asset', fileName:'licenses/'+name+'.txt', source:readFileSync(resolve('node_modules',file)) })
        },
      },
      react(),
      {
        name: 'image-model-catalog-admin',
        async configureServer(server) {
          const origin = process.env.MODEL_ADMIN_ORIGIN || `http://127.0.0.1:${server.config.server.port ?? 5173}`
          const admin = await createModelCatalogAdmin({ dataDir: process.env.MODEL_CATALOG_DATA_DIR || resolve('.local/model-catalog-admin'), origin })
          server.httpServer?.once('close', () => { void admin.close() })
          server.middlewares.use((req, res, next) => {
            if (req.url?.split('?')[0] === '/model-admin/') { res.writeHead(302, { Location: '/model-admin' }); res.end(); return }
            void admin.handle(req, res).then(handled => { if (!handled) next() }).catch(() => { res.statusCode = 503; res.end('{"error":"模型管理服务暂不可用"}') })
          })
        },
        async configurePreviewServer(server) {
          const origin = process.env.MODEL_ADMIN_ORIGIN || `http://127.0.0.1:${server.config.preview.port ?? 4173}`
          const admin = await createModelCatalogAdmin({ dataDir: process.env.MODEL_CATALOG_DATA_DIR || resolve('.local/model-catalog-admin'), origin })
          server.httpServer.once('close', () => { void admin.close() })
          server.middlewares.use((req, res, next) => {
            if (req.url?.split('?')[0] === '/model-admin/') { res.writeHead(302, { Location: '/model-admin' }); res.end(); return }
            void admin.handle(req, res).then(handled => { if (!handled) next() }).catch(() => { res.statusCode = 503; res.end('{"error":"模型管理服务暂不可用"}') })
          })
        },
        generateBundle() {
          this.emitFile({ type: 'asset', fileName: 'image-model-catalog.json', source: readFileSync(imageModelCatalogPath) })
        },
      },
      {
        name: 'image-line-catalog',
        configureServer(server) {
          server.middlewares.use('/image-line-catalog.json', (_req, res) => {
            res.setHeader('Content-Type', 'application/json; charset=utf-8')
            res.setHeader('Cache-Control', 'no-store')
            res.end(readFileSync(imageLineCatalogPath))
          })
        },
        generateBundle() {
          this.emitFile({ type: 'asset', fileName: 'image-line-catalog.json', source: readFileSync(imageLineCatalogPath) })
        },
      },
      {
        name: 'uguu-upload',
        configureServer(server) { server.middlewares.use(uguuUploadMiddleware) },
        configurePreviewServer(server) { server.middlewares.use(uguuUploadMiddleware) },
      },
      {
        name: 'visionary-result',
        configureServer(server) { server.middlewares.use(visionaryResultMiddleware) },
        configurePreviewServer(server) { server.middlewares.use(visionaryResultMiddleware) },
      },
      {
        name: 'app-version-manifest',
        configureServer(server) {
          server.middlewares.use(createMidjourneyProxyMiddleware(devProxyConfig))
          server.middlewares.use('/version.json', (_req, res) => {
            res.setHeader('Content-Type', 'application/json; charset=utf-8')
            res.setHeader('Cache-Control', 'no-store')
            res.end(JSON.stringify(versionManifest, null, 2))
          })
          server.middlewares.use('/download-proxy', (req, res) => {
            const requestUrl = new URL(req.url ?? '', 'http://localhost')
            const targetUrl = isAllowedDownloadProxyUrl(requestUrl.searchParams.get('url') ?? '')
            if (!targetUrl) {
              res.statusCode = 403
              res.end('Forbidden')
              return
            }

            proxyDownloadUrl(targetUrl, req, res)
          })
          server.middlewares.use((req, res, next) => {
            if (!req.url?.startsWith('/api-proxy/v1/videos')) {
              next()
              return
            }
            if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'POST' && req.method !== 'OPTIONS') {
              res.statusCode = 405
              res.end('Method Not Allowed')
              return
            }
            if (req.method === 'OPTIONS') {
              res.statusCode = 204
              res.setHeader('Access-Control-Allow-Methods', 'GET,HEAD,POST,OPTIONS')
              res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Range')
              res.end()
              return
            }
            void proxyVideoRequest(req, res).catch(() => {
              if (!res.headersSent) {
                res.statusCode = 502
                res.setHeader('Content-Type', 'application/json; charset=utf-8')
                res.end(JSON.stringify({ error: '视频代理请求失败' }))
              } else {
                res.end()
              }
            })
          })
        },
        generateBundle() {
          this.emitFile({
            type: 'asset',
            fileName: 'version.json',
            source: JSON.stringify(versionManifest, null, 2),
          })
        },
      },
    ],
    base: './',
    build: { rollupOptions: { input: { main: resolve('index.html'), office: resolve('office.html') } } },
    test: {
      include: ['src/**/*.{test,spec}.?(c|m)[jt]s?(x)', 'server/**/*.test.ts'],
      exclude: [...configDefaults.exclude, '**/.worktrees/**'],
      maxWorkers: 4,
    },
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
      __BUILD_TIME__: JSON.stringify(buildTime),
      __BUILD_ID__: JSON.stringify(buildId),
      __GIT_COMMIT__: JSON.stringify(gitCommit),
      __DEV_PROXY_CONFIG__: JSON.stringify(devProxyConfig),
      __UPSTREAM_URL__: JSON.stringify(process.env.UPSTREAM_URL || ''),
      __AITTCO_UPSTREAM_URL__: JSON.stringify(process.env.AITTCO_UPSTREAM_URL || ''),
    },
    server: {
      host: true,
      // Electron profiles and project fixtures are rewritten during desktop tests.
      // Watching them can keep Windows directory handles open across rename checks.
      watch: { ignored: ['**/output/workbench/**'] },
      proxy:
        devProxyConfig?.enabled
          ? {
              [devProxyConfig.prefix]: {
                target: devProxyConfig.target,
                changeOrigin: devProxyConfig.changeOrigin,
                secure: devProxyConfig.secure,
                rewrite: (path) =>
                  path.replace(
                    new RegExp(`^${devProxyConfig.prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`),
                    '',
                  ),
              },
            }
          : undefined,
    },
  }
})
