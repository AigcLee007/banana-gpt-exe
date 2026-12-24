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
