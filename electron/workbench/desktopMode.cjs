const previewMetadata = {
  name: 'aittco-workbench-agent-preview',
  productName: '艾特智绘工作台体验版',
  workbenchAgentPreview: true,
}

function desktopMode(packaged, manifest, env) {
  const builtPreview = packaged && Object.entries(previewMetadata).every(([key, value]) => manifest[key] === value)
  const isDev = !packaged && Boolean(env.VITE_DEV_SERVER_URL)
  const workbench = builtPreview || env.AITTCO_WORKBENCH === '1'
  const preview = builtPreview || (!packaged && !isDev && workbench && env.AITTCO_WORKBENCH_AGENT_PREVIEW === '1')
  return { preview, workbench, isDev, allowUpdates: packaged && !preview }
}
module.exports = { desktopMode, previewMetadata }
