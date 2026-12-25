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
