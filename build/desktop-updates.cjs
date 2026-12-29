const { build } = require('../package.json')
const target = process.env.AITTCO_CORE_TARGET === 'host'
  ? require('../electron/workbench/coreBinary.cjs').target : process.env.AITTCO_CORE_TARGET
const extraResources = require('./workbench-binaries.cjs').forTarget(target)

// Empty GitHub secrets are exported as empty strings; electron-builder treats
// CSC_LINK="" as a certificate path and resolves it to the project directory.
for (const name of [
  'CSC_LINK',
  'CSC_KEY_PASSWORD',
  'CSC_INSTALLER_LINK',
  'CSC_INSTALLER_KEY_PASSWORD',
  'WIN_CSC_LINK',
  'WIN_CSC_KEY_PASSWORD',
]) {
  if (process.env[name]?.trim() === '') delete process.env[name]
}

module.exports = {
  ...build,
  nsis: { ...build.nsis, include: 'build/windows-space.nsh' },
  ...(extraResources ? { extraResources } : {}),
  beforePack({ electronPlatformName, arch }) {
    if (!extraResources) throw Error('CODEX_UNAVAILABLE')
    if (electronPlatformName === 'win32')
      require('./nsis-template.cjs').useStableInstaller()
    const { Arch } = require('electron-builder')
    if (target !== `${electronPlatformName}-${Arch[arch]}`) throw Error('CODEX_UNAVAILABLE')
  },
  ...(process.env.RELEASE_NOTES ? { releaseInfo: { releaseNotes: process.env.RELEASE_NOTES } } : {}),
  // Public versions use -banana.N; serve them on the fixed production channel.
  detectUpdateChannel: false,
  artifactName: 'aittco-${version}-${os}-${arch}.${ext}',
  win: {
    ...build.win,
    // Signing this third-party file again would invalidate its pinned digest.
    signExts: ['!codex.exe'],
    forceCodeSigning: Boolean(process.env.WIN_CSC_LINK),
    publish: { provider: 'generic', url: 'https://m.aittco.com/downloads/updates/win-${arch}/', channel: 'latest' },
  },
  mac: {
    ...build.mac,
    ...(extraResources ? { signIgnore: ['workbench-core/codex$'] } : {}),
    target: ['dmg'],
    // Manual DMGs use ad-hoc signatures, which have no Developer ID Team ID.
    ...(process.env.CSC_LINK ? {} : { identity: '-', hardenedRuntime: false }),
  },
}
