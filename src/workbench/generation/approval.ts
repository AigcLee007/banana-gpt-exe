import { useEffect, useRef, useState } from 'react'
import { getBananaModelCreditsPerImage } from '../../lib/bananaModels'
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

// The site charged 0.30 yuan per 1K image in the 2026-12-26 receipt check.
// Do not round a fee cap down to the one-decimal catalog display.
export function workbenchImageEstimate(...args: Parameters<typeof getBananaModelCreditsPerImage>) {
  const price = getBananaModelCreditsPerImage(...args)
  return args[0] === 'gpt-image-2' && args[1] === '1K' && price === 3.7 ? 3.75 : price
}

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
