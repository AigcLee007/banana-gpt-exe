function checkPreview(args, env) {
  if (env.DESKTOP_RELEASE === 'true' || env.AITTCO_CORE_TARGET !== 'win32-x64' ||
      JSON.stringify(args) !== JSON.stringify(['--win', '--x64', '--dir', '--publish', 'never'])) {
    throw Error('The workbench preview supports local Windows --dir builds only')
  }
}
module.exports = { checkPreview }
