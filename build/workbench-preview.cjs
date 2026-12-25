const { previewMetadata } = require('../electron/workbench/desktopMode.cjs')
const { checkPreview } = require('./workbench-preview-guard.cjs')
const args = process.argv.slice(2)
if (args[0] !== '--config' || args[1] !== 'build/workbench-preview.cjs') throw Error('Use npm run workbench:pack')
checkPreview(args.slice(2), process.env)
const base = require('./desktop-updates.cjs')

module.exports = {
  ...base,
  appId: 'com.aigclee007.workbench.agentpreview',
  productName: previewMetadata.productName,
  extraMetadata: previewMetadata,
  directories: { output: process.env.AITTCO_PREVIEW_OUTPUT || 'output/workbench/agent-preview' },
  win: { ...base.win, target: ['dir'], publish: null, forceCodeSigning: false },
}
