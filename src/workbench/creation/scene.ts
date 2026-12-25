export const sizes = { '16:9': [1280, 720], '1:1': [1080, 1080], '9:16': [720, 1280], '4:5': [864, 1080] } as const
export const palettes = {
  暮山: ['#20254f', '#9973bc', '#ffbf99'],
  海湾: ['#07314c', '#128d99', '#98e3ca'],
  琥珀: ['#581a35', '#e46344', '#ffd889'],
  深空: ['#0b1329', '#284891', '#66beff'],
}
export type Scene = {
  ratio: keyof typeof sizes
  palette: keyof typeof palettes
  solid: string
  title: string
  position: number
  scale: number
  x: number
  y: number
  photo?: ImageBitmap
}
export const initial: Scene = { ratio: '16:9', palette: '暮山', solid: '', title: '', position: 50, scale: 1, x: 50, y: 50 }

export function background(ctx: CanvasRenderingContext2D, scene: Scene) {
  const { width, height } = ctx.canvas
  if (scene.solid) ctx.fillStyle = scene.solid
  else {
    const wash = ctx.createLinearGradient(0, 0, width * .45, height)
    palettes[scene.palette].forEach((color, i) => wash.addColorStop(i / 2, color))
    ctx.fillStyle = wash
  }
  ctx.fillRect(0, 0, width, height)
}

export function titleLines(text: string, fits: (value: string) => boolean) {
  const lines: string[] = []
  for (const line of text.split('\n')) {
    let current = ''
    for (const char of line) {
      if (current && !fits(current + char)) {
        lines.push(current)
        current = ''
      }
      current += char
    }
    lines.push(current)
  }
  return lines
}

export function caption(ctx: CanvasRenderingContext2D, scene: Scene) {
  if (!scene.title.trim()) return
  const { width, height } = ctx.canvas
  ctx.save()
  let font = Math.round(Math.min(width,height) * .105)
  let lines: string[]
  do {
    ctx.font = `bold ${font}px "Microsoft YaHei", sans-serif`
    lines = titleLines(scene.title, value => ctx.measureText(value).width <= width * .86)
    if (lines.length * 1.35 * font <= height * .9) break
    font--
  } while (font > 4)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#fff'
  ctx.shadowColor = '#000b'
  ctx.shadowBlur = font / 4
  const half = lines.length * font * .675
  const center = Math.min(height-half, Math.max(half, scene.position * height / 100))
  lines.forEach((line, i) => ctx.fillText(line, width / 2, center + (i - (lines.length-1)/2) * font * 1.35))
  ctx.restore()
}

export function cover(w: number, h: number, source: {width:number, height:number}, scale: number, x: number, y: number) {
  const zoom = Math.max(w/source.width, h/source.height) * Math.max(1,scale)
  const width = source.width * zoom, height = source.height * zoom
  return [(w-width)*x/100, (h-height)*y/100, width, height] as const
}
export function paint(canvas: HTMLCanvasElement, scene: Scene) {
  const ctx = canvas.getContext('2d')!
  background(ctx, scene)
  if (scene.photo) ctx.drawImage(scene.photo, ...cover(canvas.width, canvas.height, scene.photo, scene.scale, scene.x, scene.y))
  caption(ctx, scene)
}
