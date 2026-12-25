import { getAudioDuration, getVideoMetadata } from '../../lib/videoDb'
import { VIDEO_MODELS } from '../../lib/videoModels'
import type { VideoReferenceType } from '../../lib/videoTypes'

export const imageTypes = ['image/png', 'image/jpeg', 'image/webp']
export const referenceAccept = [...imageTypes, 'video/*', 'audio/*'].join(',')
export type VideoReference = { file: File, type: VideoReferenceType, seconds: number }


export async function checkReferences(files: File[], model = VIDEO_MODELS['MiniMax-H3']): Promise<VideoReference[]> {
  if (!files.length || files.reduce((sum, file) => sum + file.size, 0) > 128 * 1024 * 1024) {
    throw Error('请添加参考素材，合计不能超过 128 MiB。')
  }
  const limits = model.modes.ref2v
  const left = { image: limits?.maxImages ?? 0, audio: limits?.maxAudios ?? 0, video: limits?.maxVideos ?? 0 }
  const items = files.map(file => {
    const type = file.type.split('/')[0]
    if (!file.size || !(type === 'video' || type === 'audio' || (type === 'image' && imageTypes.includes(file.type)))) {
      throw Error('请选择 PNG、JPEG、WebP 图片或有效的音视频文件。')
    }
    if (--left[type] < 0) throw Error(`最多可添加 ${limits?.maxImages ?? 0} 张图片、${limits?.maxVideos ?? 0} 段视频和 ${limits?.maxAudios ?? 0} 段音频。`)
    if (model.referenceUpload && file.size > 50 * 1024 * 1024) throw Error('单个临时公开上传素材不能超过 50 MiB。')
    return { file, type, seconds: 0 } as VideoReference
  })
  for (const item of items) {
    if (item.type === 'image') {
      const bitmap = await createImageBitmap(item.file).catch(() => null)
      if (!bitmap) throw Error('无法读取参考图，请更换后再试。')
      bitmap.close()
    } else {
      const metadata = item.type === 'video' ? await getVideoMetadata(item.file) : { duration: await getAudioDuration(item.file) }
      if (!metadata.duration || (item.type === 'video' && !metadata.width)) throw Error('无法读取音视频或时长，请检查文件格式。')
      item.seconds = metadata.duration
    }
  }
  return items
}

export async function currentFrame(video: HTMLVideoElement) {
  if (video.readyState < 2 || video.seeking || !video.videoWidth) throw Error()
  video.pause()
  const canvas = document.createElement('canvas')
  canvas.width = video.videoWidth
  canvas.height = video.videoHeight
  const context = canvas.getContext('2d')
  if (!context) throw Error()
  context.drawImage(video, 0, 0)
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw Error()
  return new File([blob], 'frame.png', { type: 'image/png' })
}
