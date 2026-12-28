const { extname } = require('node:path')
function documentType(name) {
  if (typeof name !== 'string' || name.length > 160 || name !== name.trim() ||
      /[<>:"/\\|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]/u.test(name) ||
      /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9]) *\./i.test(name)) return null
  const ext = extname(name).slice(1).toLowerCase()
  return ['docx','xlsx','pptx','pdf'].includes(ext) ? ext : null
}
module.exports = { documentType }
