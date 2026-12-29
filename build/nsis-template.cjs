// electron-builder #7921. A fresh install or recovery has no registration.
// Avoid the entire System.dll known-folder probe, including the raw pointer
// read. Keep NSIS's LocalAppData fallback, existing registration and /D.
const fs = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { createHash } = require('node:crypto')

let active
function useStableInstaller() {
  const nsis = require('app-builder-lib/out/targets/nsis/nsisUtil')
  if (active && nsis.nsisTemplatesDir === active) return active
  const source = nsis.nsisTemplatesDir
  const template = fs.readFileSync(join(source, 'multiUser.nsh'), 'utf8')
  if (createHash('sha256').update(template).digest('hex') !==
    '401ed51f541f6bfdbf8f855b026ff6708f20ed2c67569f7b89e5f6942e1e8558')
    throw Error('Review updated electron-builder per-user NSIS template before building')
  const fixed = template.replace(/      System::Store S[\s\S]*?System::Store L\r?\n/, '')
  if (fixed.includes('System::Store') || fixed.includes('SHGetKnownFolderPath') ||
      !fixed.includes('StrCpy $0 "$LocalAppData\\Programs"'))
    throw Error('Failed to prepare NSIS per-user directory fallback')
  // No change to node_modules or other builds. The builder reads its scripts
  // and invokes makensis relative to this process-local template directory.
  const directory = fs.mkdtempSync(join(tmpdir(), 'aittco-nsis-'))
  process.once('exit', () => fs.rmSync(directory, { recursive:true, force:true }))
  fs.cpSync(source, directory, { recursive:true })
  fs.writeFileSync(join(directory, 'multiUser.nsh'), fixed)
  active = nsis.nsisTemplatesDir = directory
  return directory
}
module.exports = { useStableInstaller }
