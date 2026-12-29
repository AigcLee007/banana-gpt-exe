// Disposable fixture, isolated from all production application IDs.
const { build, Platform, Arch } = require('electron-builder')
const { join, resolve } = require('node:path')
const { copyFileSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs')
const assert = require('node:assert/strict')

assert.equal(process.platform, 'win32')
const local = process.env.P09_LOCAL_LAB === '1'
assert.ok(local || process.env.GITHUB_ACTIONS === 'true')
const root = resolve(local ? 'output/workbench/p09review' : process.env.RUNNER_TEMP, 'p09-interrupt')
const stage = join(root, 'stage')
const name = 'P09InstallFixture'
const binary = join(stage, name + '.exe')
const templates = require('../../build/nsis-template.cjs').useStableInstaller()
const template = file => readFileSync(join(templates, file), 'utf8')
mkdirSync(join(stage, 'resources'), { recursive:true })
copyFileSync(require('7zip-bin').path7za, binary)
const script = join(root, 'interrupt.nsi')
const section = join(root, 'fault.nsh')
const hook = '!insertmacro installApplicationFiles'
assert.equal(template('installSection.nsh').split(hook).length, 2)
writeFileSync(section, template('installSection.nsh').replace(hook, [
  'File /oname=payload.txt "' + join(stage,'payload.txt') + '"',
  'SetErrorLevel 73',
  'Quit',
  hook,
].join('\n')))
// A custom test script requires an uninstaller input. The injected exit
// always precedes that code and the fixture never registers itself.
writeFileSync(script, '!define /redef UNINSTALLER_OUT_FILE "' + binary + '"\n' +
  template('installer.nsi').replace('!include "installSection.nsh"', '!include "' + section + '"'))

async function make(kind, version) {
  writeFileSync(join(stage, 'payload.txt'), version)
  const config = {
    appId:'com.aittco.p09interruptfixture', productName:name, compression:'store',
    extraMetadata:{ name:'p09-interrupt-fixture', version },
    directories:{ output:join(root,kind) }, artifactName:'fixture.exe',
    win:{ executableName:name, signAndEditExecutable:false },
    nsis:{
      include:'build/windows-space.nsh', oneClick:false, perMachine:false,
      allowElevation:false, allowToChangeInstallationDirectory:true,
      createDesktopShortcut:false, createStartMenuShortcut:false, runAfterFinish:false,
      ...(kind === 'fault' ? { script } : {}),
    },
  }
  await build({config, prepackaged:stage, targets:Platform.WINDOWS.createTarget('nsis',Arch.x64), publish:'never'})
}
make('old','0.0.1').then(() => make('fault','0.0.2')).then(() => make('new','0.0.3'))
  .catch(error => { console.error(error); process.exitCode = 1 })
