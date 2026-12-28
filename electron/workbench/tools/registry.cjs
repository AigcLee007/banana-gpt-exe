// Permissions are selected by the host, never by a tool result.
function effective(requested, project, installed) {
  return [...new Set(requested)].filter(name => project.includes(name) && installed.includes(name))
}
module.exports = { effective }
