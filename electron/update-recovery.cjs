const fs = require('node:fs')
const path = require('node:path')
const MiB = 1024 * 1024

class UpdateGuardError extends Error {}

function disk(directory) {
  // The first download may not have created the updater's cache yet.
  for (;;) {
    try {
      const { dev } = fs.statSync(directory, { bigint: true })
      const { bavail, bsize } = fs.statfsSync(directory, { bigint: true })
      return { dev, free: bavail * bsize }
    } catch (error) {
      const parent = path.dirname(directory)
      if (error.code !== 'ENOENT' || parent === directory) throw error
      directory = parent
    }
  }
}

function checkSpace(install, temp, cache, size, measure = disk) {
  if (!Number.isSafeInteger(size) || size <= 0 || size > Number.MAX_SAFE_INTEGER / 8)
    throw new UpdateGuardError('无法确认安装包大小，请重新检查更新。')
  // Compressed feed size is known before download. Budget extraction and
  // installation together on shared volumes, reserving headroom once per disk.
  const disks = new Map()
  try {
    for (const [dir, bytes, name] of [
      [install, Math.max(1024 * MiB, 4 * size), '安装'],
      [temp, size, '临时文件'],
      ...(cache ? [[cache, size, '下载']] : []),
    ]) {
      const { dev, free } = measure(dir)
      const entry = disks.get(dev) || { needed: 128 * MiB, free, names: [] }
      entry.needed += bytes
      entry.names.push(name)
      disks.set(dev, entry)
    }
  } catch { throw new UpdateGuardError('无法读取磁盘可用空间，请检查磁盘后重试。') }
  for (const { needed, free, names } of disks.values()) {
    if (free < BigInt(needed)) throw new UpdateGuardError(
      names.join('、') + '所在磁盘空间不足，预计需要 ' + Math.ceil(needed / MiB) +
      ' MiB，当前可用 ' + (free / BigInt(MiB)) + ' MiB。请清理空间后重试。')
  }
}

function createRecovery(profile, install, temp, measure = disk) {
  const marker = path.join(profile, 'pending-install.json')
  const pending = marker + '.tmp'
  function remove(file) {
    try { fs.unlinkSync(file) } catch { /* a locked record must not prevent startup */ }
  }
  return {
    async beforeDownload(updater, size) {
      const helper = await updater.getOrCreateDownloadHelper()
      checkSpace(install, temp, helper.cacheDirForPendingUpdate, size, measure)
    },
    beforeInstall(from, to, size) {
      checkSpace(install, temp, null, size, measure)
      try {
        remove(pending)
        fs.writeFileSync(pending, JSON.stringify({ from, to }), { flag: 'wx', flush: true })
        fs.renameSync(pending, marker)
      } catch { throw new UpdateGuardError('无法保存安装恢复记录，请检查磁盘空间和写入权限后重试。') }
    },
    interrupted(version) {
      // A shutdown between flush and rename can leave only the temporary
      // record. It can request a normal feed check, never supply a URL or path.
      for (const file of [pending, marker]) {
        try {
          const stat = fs.lstatSync(file)
          if (!stat.isFile() || stat.size > 1024) continue
          const { from, to } = JSON.parse(fs.readFileSync(file, 'utf8'))
          if (to === version) break
          if (from === version && typeof to === 'string' && to.length > 0) return true
        } catch (error) {
          if (error.code && error.code !== 'ENOENT') return false
        }
      }
      this.clear()
      return false
    },
    clear() {
      remove(pending)
      remove(marker)
    },
  }
}

module.exports = { createRecovery, checkSpace, UpdateGuardError }
