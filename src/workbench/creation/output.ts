export function snapshot(canvas: HTMLCanvasElement, format: 'png' | 'jpeg') {
  return new Promise<Blob>((resolve, reject) => {
    const mime = `image/${format}`
    canvas.toBlob(blob => blob?.size && blob.type === mime ? resolve(blob) : reject(new Error('无法导出图片')), mime, .94)
  })
}
export function download(blob: Blob) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = `艾特智绘-${Date.now()}.${blob.type.split('/')[1].split(';')[0]}`
  try { link.click() } finally { setTimeout(() => URL.revokeObjectURL(link.href), 30000) }
}
