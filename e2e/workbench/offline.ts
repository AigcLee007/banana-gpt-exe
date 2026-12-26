import { _electron } from '@playwright/test'

// These restrictions live only in the disposable Electron test process.
export async function launchOffline(options: NonNullable<Parameters<typeof _electron.launch>[0]>, loopbackPort = 0) {
  const app = await _electron.launch({
    ...options,
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server', ...(options.args ?? [])],
  })
  try {
    // During early Electron startup the inspector can discard the first
    // evaluation. Wait for a live window before installing the fetch dispatcher.
    await app.firstWindow()
    await app.evaluate(({ session }, port) => {
      // A connection can retain fetch before a spec has installed its handler.
      // Keep one stable dispatcher and never fall through to native fetch.
      let mock: typeof fetch | undefined
      const dispatch: typeof fetch = async (url, init) => {
        if (!mock) throw Error('Offline fixture not ready')
        return mock(url, init)
      }
      Object.defineProperty(globalThis, 'fetch', {
        get: () => dispatch,
        set: (handler: typeof fetch) => { mock = handler },
        configurable: false,
      })
      // Also deny Node TCP for already captured fetch references. Preserve IPC pipes.
      const socket = process.getBuiltinModule('net').Socket.prototype
      const connect = socket.connect
      socket.connect = function (...args: unknown[]) {
        const first = Array.isArray(args[0]) ? args[0][0] : args[0]
        if (port && first && typeof first === 'object' && 'host' in first && first.host === '127.0.0.1' &&
          'port' in first && first.port === port) return Reflect.apply(connect, this, args)
        if (typeof first === 'string' && !/^\d+$/.test(first) ||
          first && typeof first === 'object' && 'path' in first && first.path)
          return Reflect.apply(connect, this, args)
        throw Error('Offline fixture blocked TCP')
      }
      session.defaultSession.webRequest.onBeforeRequest(
        { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
        (_, done) => done({ cancel: true }),
      )
    }, loopbackPort)
    return app
  } catch (error) {
    await app.close()
    throw error
  }
}
