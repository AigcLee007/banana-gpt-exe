import { useEffect, useState } from 'react'
import { useStore } from '../store'
import type { AppSettings } from '../types'

export const draftKey = (projectId: string, threadId: string) => JSON.stringify([projectId, threadId])

// Only the guest composer uses sessionStorage. Connected drafts live in the encrypted workspace.
function storageKey(settings: AppSettings) {
  return 'workbench:draft:' + JSON.stringify([settings.activeProfileId, draftKey('local', 'new')])
}

function readDraft(settings: AppSettings) {
  try {
    return window.sessionStorage.getItem(storageKey(settings)) ?? ''
  } catch {
    return ''
  }
}

export function canPersistDraft(settings: AppSettings, value: string) {
  return !/\b(?:sk-[\w-]{8,}|bearer\s+\S+|api[_-]?key\s*[:=])/i.test(value) &&
    ![settings, ...settings.profiles].some(({ apiKey }) => apiKey && value.includes(apiKey))
}

function saveDraft(settings: AppSettings, value: string) {
  try {
    const key = storageKey(settings)
    // Remove the previous value first so a failed write cannot restore stale text.
    window.sessionStorage.removeItem(key)
    if (!value || !canPersistDraft(settings, value)) return
    window.sessionStorage.setItem(key, value)
  } catch {
    // Storage may be blocked or full. Editing still works in memory.
  }
}

export function useWorkbenchDraft(enabled: boolean) {
  const [draft, setDraft] = useState(() => enabled ? readDraft(useStore.getState().settings) : '')

  useEffect(() => {
    if (!enabled) return
    return useStore.subscribe(({ settings }, { settings: previous }) => {
      if (settings.activeProfileId === previous.activeProfileId &&
          settings.apiKey === previous.apiKey && settings.baseUrl === previous.baseUrl) return
      saveDraft(previous, '')
      saveDraft(settings, '')
      setDraft('')
    })
  }, [enabled])

  function update(value: string) {
    if (!enabled) return
    saveDraft(useStore.getState().settings, value)
    setDraft(value)
  }

  return [draft, update] as const
}
