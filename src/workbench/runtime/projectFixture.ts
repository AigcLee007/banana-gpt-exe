import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'

// The Windows file watcher can keep a nested directory open while a test
// renames it. Vite excludes output/workbench. The system temp directory is
// inside AppData on Windows, which the real project picker must reject.
export function projectFixture(prefix: string) {
  if (!/^[a-z-]+-$/.test(prefix)) throw Error('Invalid project fixture prefix')
  let parent = realpathSync.native(process.cwd())
  for (const part of ['output', 'workbench']) {
    parent = join(parent, part)
    mkdirSync(parent, { recursive: true })
    if (realpathSync.native(parent) !== parent) throw Error('Unexpected project fixture parent')
  }
  const base = mkdtempSync(join(parent, prefix))
  if (dirname(base) !== parent || realpathSync.native(base) !== base) throw Error('Unexpected project fixture path')
  return base
}
