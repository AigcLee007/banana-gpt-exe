import { readRuntimeEnv } from './runtimeEnv'

const sources = {
  'https://visionary.beer': { prefix: '/image-result/1', path: /^\/api\/generations\/[A-Za-z0-9_./~-]+$/ },
  'https://media.visionary.beer': { prefix: '/image-result/2', path: /^\/media\/[A-Za-z0-9_./~-]+$/ },
} as const

export function hasVisionaryResultProxy(): boolean {
  return import.meta.env.DEV || readRuntimeEnv(import.meta.env.VITE_DOCKER_DEPLOYMENT) === 'true'
    || (typeof window !== 'undefined' && window.location?.protocol === 'app:')
}

export function isVisionaryResultUrl(value: string): boolean {
  try {
    return Object.hasOwn(sources, new URL(value).origin)
  } catch {
    return false
  }
}

export function visionaryResultProxyPath(value: string): string | undefined {
  try {
    const url = new URL(value)
    const source = sources[url.origin as keyof typeof sources]
    if (!source || url.username || url.password || !source.path.test(url.pathname)) return undefined
    return `${source.prefix}${url.pathname}${url.search}`
  } catch {
    return undefined
  }
}
