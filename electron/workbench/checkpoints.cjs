function canUndo(point, runId, currentVersion) {
  return Boolean(runId && point?.runId === runId && point.afterVersion && point.afterVersion === currentVersion)
}

module.exports = { canUndo }
