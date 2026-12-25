import { play } from './motion'

export function record(canvas: HTMLCanvasElement, seconds: number, draw: (t: number) => void, signal: AbortSignal) {
  return new Promise<Blob>((resolve, reject) => {
    if (signal.aborted || !globalThis.MediaRecorder || !canvas.captureStream || !MediaRecorder.isTypeSupported('video/webm;codecs=vp8')) {
      reject(new Error('当前环境无法录制 WebM'))
      return
    }
    const stream = canvas.captureStream(24)
    const chunks: Blob[] = []
    let recorder: MediaRecorder | undefined
    let failed = false
    let cancel: (() => void) | undefined
    const timeout = setTimeout(fail, (seconds+8)*1000)
    function cleanup() {
      clearTimeout(timeout)
      cancel?.()
      signal.removeEventListener('abort',fail)
      stream.getTracks().forEach(track => track.stop())
    }
    function fail() {
      if (failed) return
      failed = true
      cleanup()
      reject(new Error('录制已中断'))
      if (recorder?.state === 'recording') recorder.stop()
    }
    signal.addEventListener('abort',fail,{once:true})
    try {
      const encoder = recorder = new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8',videoBitsPerSecond:4_000_000})
      encoder.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
      encoder.onerror = fail
      encoder.onstop = () => {
        if (failed) return
        cleanup()
        if (!chunks.length) reject(new Error('没有录制到画面'))
        else resolve(new Blob(chunks,{type:'video/webm'}))
      }
      // Wait for the first encoded frame before starting the motion clock.
      // Under CPU pressure encoder.start() may precede actual capture by hundreds of ms.
      encoder.onstart = () => {
        if (failed) return
        cancel?.()
        cancel = play(seconds,0,t => {
          if (failed) return
          try { draw(t) } catch { fail() }
        },() => {
          if (encoder.state === 'recording') encoder.stop()
        })
        if (failed) cancel()
      }
      function prime() {
        if (failed) return
        try {
          draw(0)
          const pending = requestAnimationFrame(prime)
          cancel = () => cancelAnimationFrame(pending)
        } catch { fail() }
      }
      encoder.start()
      prime()
    } catch { fail() }
  })
}
