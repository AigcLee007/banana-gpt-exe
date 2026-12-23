import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { expect, it } from 'vitest'
import { requestedLegacyMode, resolveScreen } from './navigation'

it('requires an enabled unmanaged desktop and respects the selected view', () => {
  expect(resolveScreen(true, false, true, 'workbench', 'video')).toBe('workbench')
  expect(resolveScreen(true, true, true, 'workbench', 'video')).toBe('video')
  expect(resolveScreen(false, false, true, 'workbench', 'agent')).toBe('agent')
  expect(resolveScreen(true, false, false, 'workbench', 'gallery')).toBe('gallery')
  expect(resolveScreen(true, false, true, 'legacy', 'agent')).toBe('agent')
})

it('only accepts classic deep links', () => {
  for (const mode of ['agent', 'gallery', 'video']) {
    expect(requestedLegacyMode(new URLSearchParams({ mode }))).toBe(mode)
  }
  expect(requestedLegacyMode(new URLSearchParams('mode=workbench'))).toBeNull()
  expect(requestedLegacyMode(new URLSearchParams())).toBeNull()
})

it('exposes the opt-in only to the main frame', () => {
  const preload = readFileSync(new URL('../../electron/preload.cjs', import.meta.url), 'utf8')
  function exposed(argv: string[], isMainFrame = true) {
    const globals = new Map()
    runInNewContext(preload, {
      process: { argv, isMainFrame },
      location: { protocol: 'app:', host: 'local' },
      require: () => ({ contextBridge: { exposeInMainWorld: globals.set.bind(globals) } }),
    })
    return globals.get('desktopWorkbenchEnabled')
  }
  expect(exposed([])).toBeUndefined()
  expect(exposed(['--aittco-workbench='])).toBeUndefined()
  expect(exposed(['--aittco-workbench=app://local'], false)).toBeUndefined()
  expect(exposed(['--aittco-workbench=https://example.org'])).toBeUndefined()
  expect(exposed(['--aittco-workbench=app://local'])).toBe(true)
})
