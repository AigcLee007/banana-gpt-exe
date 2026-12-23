import type { AppMode } from '../types'

export function requestedLegacyMode(params: URLSearchParams): AppMode | null {
  const mode = params.get('mode')
  return mode === 'gallery' || mode === 'video' || mode === 'agent' ? mode : null
}

export function resolveScreen(
  desktop: boolean,
  managed: boolean,
  enabled: boolean,
  view: 'workbench' | 'legacy',
  old: AppMode,
): AppMode | 'workbench' {
  return desktop && !managed && enabled && view === 'workbench' ? 'workbench' : old
}
