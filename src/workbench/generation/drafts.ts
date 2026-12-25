import { useEffect, useRef, useState } from 'react'
import { useStore } from '../../store'
import { canPersistDraft } from '../workspaceStore'
import type { CreationProps } from './types'

// The editor is keyed by session, task and launch nonce. Only persist form values,
// never references, approval state, provider details or billing credentials.
export function useCreationDraft<T>(scope: Pick<CreationProps,'session'|'task'|'project'|'launch'>,
  kind: 'image'|'video'|'plan'|'canvas', value: T, restore: (saved:T)=>void) {
  const { session, task, project, launch } = scope
  const [ready, setReady] = useState(false)
  const json = JSON.stringify(value)
  const failedValue = useRef<string | undefined>(undefined)
  const latest = useRef(json)
  latest.current = json
  const warn = () => useStore.getState().showToast('创作草稿未能保存或恢复，请检查内容和本机空间。')
  useEffect(() => {
    let live = true
    const bridge = window.workbench
    if (!session || !bridge?.creationDraft || (launch && !launch.restore)) { setReady(true); return }
    void bridge.creationDraft(session,task,project,kind).then(text => {
      if (!live) return
      if (text && latest.current === json && canPersistDraft(useStore.getState().settings,text)) restore(JSON.parse(text))
      setReady(true)
    }).catch(() => {
      if (!live) return
      failedValue.current = latest.current
      setReady(true)
      warn()
    })
    return () => { live = false }
  }, [session,task,project,kind,launch?.nonce])
  useEffect(() => {
    if (!session || !ready || !window.workbench?.creationDraft) return
    if (failedValue.current === json) return
    failedValue.current = undefined
    const safe = canPersistDraft(useStore.getState().settings,json)
    void window.workbench.creationDraft(session,task,project,kind,safe ? json : '').catch(warn)
  }, [ready,session,task,project,kind,json])
  return ready
}
