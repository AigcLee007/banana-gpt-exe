import assert from 'node:assert/strict'
export function verify(report) {
  assert.deepEqual(report.generatedKinds, ['image', 'image', 'video'])
  assert.equal(report.createRequests, 3)
  assert.equal(report.createRequestsAfterRestart, 0)
  assert.equal(report.readableAssets, 3)
  assert.ok(Number.isFinite(report.videoDuration) && Math.abs(report.videoDuration - 5) < 0.1)
  for (const key of ['desktopVerified','mobileVerified','testsPassed']) assert.equal(report[key], true)
  assert.equal(report.publishRequests, 0)
}
