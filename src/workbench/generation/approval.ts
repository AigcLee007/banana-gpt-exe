import { useEffect, useRef, useState } from 'react'
import type { ImageRun } from './imageHistory'

export function uncertainImage(row: ImageRun) {
  return (
    !row.remote &&
    (row.submitting || (row.submitting === undefined && row.status === 'interrupted')) &&
    row.status !== 'done'
  )
}

export function online() {
  return typeof navigator === 'undefined' || navigator.onLine !== false
}

// A receipt is not an approval. Restart, a changed quote or another click must
// never reuse permission to create another billable request.
export function withinLimit(estimate: number | undefined, limit: string) {
  if (!limit.trim()) return true
  return (
    /^\d{1,7}(?:\.\d{1,3})?$/.test(limit.trim()) &&
    estimate != null &&
    estimate > 0 &&
    Math.round(estimate * 1000) <= Math.round(Number(limit) * 1000)
  )
}
export function useApproval(signature: unknown[], estimate?: number) {
  const [limit, setLimit] = useState('')
  const allowed = withinLimit(estimate, limit)
  const token = useRef<unknown[] | undefined>(undefined)
  const [ack, setAck] = useState(false)
  const [connected, setConnected] = useState(online)
  useEffect(() => {
    const update = () => setConnected(online())
    window.addEventListener('offline', update)
    window.addEventListener('online', update)
    return () => {
      window.removeEventListener('offline', update)
      window.removeEventListener('online', update)
    }
  }, [])
  return {
    connected,
    ack,
    setAck,
    limit,
    setLimit,
    allowed,
    review() {
      token.current = signature
      setAck(false)
    },
    take() {
      const approved =
        allowed &&
        !!token.current &&
        signature.length === token.current.length &&
        signature.every((item, i) => Object.is(token.current?.[i], item)) &&
        online()
      token.current = undefined
      return approved
    },
  }
}
