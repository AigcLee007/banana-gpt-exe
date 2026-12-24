// null requests a whole-store clear. A failed read must not abort startup or erase data.
export async function mayDeleteMedia(storage: 'images' | 'media', id: string | null) {
  if (typeof window === 'undefined') return true
  try {
    if (window.desktopMayDeleteMedia) return await window.desktopMayDeleteMedia(storage, id) === true
    if (window.location.protocol !== 'app:') return true
  } catch { /* preserve the original even if the bridge is unavailable */ }
  console.warn('工作台素材索引不可用，已保留本机素材。')
  return false
}

// Keep the main-process guard until the actual IndexedDB write settles.
export async function withMediaDeletion(storage: 'images' | 'media', id: string | null, remove: () => Promise<undefined>) {
  const bridge = typeof window === 'undefined' ? undefined : window.desktopMediaDeletion
  const denied = () => {
    if (id === null) throw Error(`请先检查工作台素材引用，已保留${storage === 'images' ? '图片' : '视频'}。`)
    return undefined
  }
  if (!bridge) {
    if (typeof window !== 'undefined' && window.location.protocol === 'app:') {
      console.warn('工作台删除保护不可用，已保留本机素材。')
      return denied()
    }
    return await mayDeleteMedia(storage, id) ? remove() : denied()
  }
  let token
  try { token = await bridge.begin(storage, id) }
  catch { console.warn('工作台素材索引不可用，已保留本机素材。') }
  if (typeof token !== 'string' || !token) return denied()
  try { return await remove() }
  finally {
    try { if (!await bridge.finish(token)) throw Error() }
    catch { console.warn('素材删除保护未解除，请重启客户端后再绑定。') }
  }
}
