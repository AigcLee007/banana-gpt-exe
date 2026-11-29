import { canvasToBlob, loadImage } from './canvasImage'

const MAX_REFERENCE_BYTES = 1024 * 1024
const DRAFT_TARGET_BYTES = 4 * 1024 * 1024
const COMPRESSION_STEPS = [[2560, 0.9], [2048, 0.86], [1536, 0.82], [1024, 0.78], [768, 0.74]] as const

export function isCompressibleReferenceImage(type: string): boolean {
  return /^image\/(?:png|jpe?g|webp)$/i.test(type)
}

export function canCompressReferenceSource(dataUrl: string): boolean {
  return /^data:image\/(?:png|jpe?g|webp)[;,]|^\/image-result\/[12]\//i.test(dataUrl)
}

async function isAnimatedImage(image: Blob): Promise<boolean> {
  if (image.type === 'image/webp') {
    const header = new Uint8Array(await image.slice(12, 21).arrayBuffer())
    return header.length === 9 && String.fromCharCode(...header.subarray(0, 4)) === 'VP8X' && (header[8] & 2) !== 0
  }
  if (image.type !== 'image/png') return false
  // APNG declares animation before its first image data chunk.
  for (let offset = 8; offset + 8 <= image.size;) {
    const header = new DataView(await image.slice(offset, offset + 8).arrayBuffer())
    const type = header.getUint32(4)
    if (type === 0x6163544c) return true // acTL
    if (type === 0x49444154 || type === 0x49454e44) break // IDAT or IEND
    offset += header.getUint32(0) + 12
  }
  return false
}

/** Called only by the draft's compression action. A null result keeps the original file. */
export async function compressReferenceImage(image: Blob, referenceCount = 1): Promise<File | null> {
  const targetBytes = Math.min(MAX_REFERENCE_BYTES, Math.floor(DRAFT_TARGET_BYTES / Math.max(1, referenceCount)))
  if (image.size <= targetBytes || !isCompressibleReferenceImage(image.type) || await isAnimatedImage(image)) return null

  const url = URL.createObjectURL(image)
  const canvas = document.createElement('canvas')
  try {
    const source = await loadImage(url)
    let best = image
    let format = image.type === 'image/png' ? 'image/png' : image.type === 'image/webp' ? 'image/webp' : 'image/jpeg'
    const context = canvas.getContext('2d', { willReadFrequently: format === 'image/png' })
    if (!context) throw new Error('无法处理参考图')
    for (const [index, [edge, quality]] of COMPRESSION_STEPS.entries()) {
      const scale = Math.min(1, edge / Math.max(source.naturalWidth, source.naturalHeight))
      canvas.width = Math.max(1, Math.round(source.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(source.naturalHeight * scale))
      context.drawImage(source, 0, 0, canvas.width, canvas.height)
      if (index === 0 && format === 'image/png') {
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
        const hasAlpha = pixels.some((value, i) => i % 4 === 3 && value < 255)
        if (!hasAlpha) format = 'image/jpeg'
      }
      const encoded = await canvasToBlob(canvas, format, quality)
      if (encoded.size > 0 && encoded.size < best.size) best = encoded
      if (best.size <= targetBytes) break
    }
    if (best === image) return null
    const extension = best.type === 'image/jpeg' ? 'jpg' : best.type.slice('image/'.length)
    return new File([best], `压缩参考图.${extension}`, { type: best.type })
  } finally {
    URL.revokeObjectURL(url)
    canvas.width = canvas.height = 0
  }
}
