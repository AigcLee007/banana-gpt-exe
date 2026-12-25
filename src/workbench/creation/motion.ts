import { paint, type Scene } from './scene'
export const motions = ['推进','拉远','向右平移','淡入'] as const
export type Motion = typeof motions[number]
export function camera(motion: Motion, progress: number) {
  const t = Math.max(0,Math.min(1,progress))
  const eased = t*t*(3-2*t)
  const zoom = motion === '推进' ? eased : motion === '拉远' ? 1-eased : motion === '淡入' ? 0 : 1
  return { scale: 1+zoom*.2, x: motion === '向右平移' ? eased : .5, opacity: motion === '淡入' ? Math.min(1,t*3) : 1 }
}
export function frame(canvas: HTMLCanvasElement, scene: Scene, motion: Motion, progress: number) {
  const ctx = canvas.getContext('2d')!
  const {width,height} = canvas
  const {scale,x,opacity} = camera(motion,progress)
  ctx.save()
  try {
    ctx.translate((1-scale)*width*x,(1-scale)*height/2)
    ctx.scale(scale,scale)
    paint(canvas,scene)
    if (opacity < 1) {
      ctx.fillStyle = `rgba(0,0,0,${1-opacity})`
      ctx.fillRect(0,0,width,height)
    }
  } finally { ctx.restore() }
}

export function play(seconds: number, start: number, draw: (value:number) => void, done: () => void) {
  const since = performance.now()
  const offset = start >= 1 ? 0 : start
  let id = 0
  function tick(now: number) {
    const progress = Math.min(1, offset + Math.max(0,now-since)/(seconds*1000))
    draw(progress)
    if (progress < 1) id = requestAnimationFrame(tick)
    else done()
  }
  tick(since)
  return () => cancelAnimationFrame(id)
}
