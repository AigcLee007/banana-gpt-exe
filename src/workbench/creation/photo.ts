export async function decodePhoto(file: File) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || !file.size || file.size > 20 * 1024 ** 2)
    throw new Error('请选择 20 MB 内的 PNG、JPEG 或 WebP。')
  const bytes = new Uint8Array(await file.slice(0,12).arrayBuffer())
  const signature = (at: number, ...values: number[]) => values.every((value,i) => bytes[at+i] === value)
  const valid = file.type === 'image/png' ? signature(0,137,80,78,71,13,10,26,10) : file.type === 'image/jpeg'
    ? signature(0,255,216,255) : signature(0,82,73,70,70) && signature(8,87,69,66,80)
  if (!valid) throw new Error('图片格式与文件内容不符。')
  const image = await createImageBitmap(file).catch(() => { throw new Error('无法读取这张图片，请换一张。') })
  if (image.width * image.height > 32_000_000) {
    image.close()
    throw new Error('图片超过 3200 万像素，请先缩小。')
  }
  return image
}
