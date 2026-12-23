// Only summarizes the fixed x64 diagnostic. Never use as a runtime lease probe.
const controls = [
  'baseline', 'appContainer', 'projectReadWrite', 'siblingReadDenied', 'siblingWriteDenied',
  'childInJob', 'childSiblingDenied', 'treeStopped',
]

export function summarizeWindows(report) {
  if (!report || Object.getPrototypeOf(report) !== Object.prototype ||
      Reflect.ownKeys(report).length !== controls.length + 1 ||
      controls.some(key => Object.getOwnPropertyDescriptor(report, key)?.value !== true)) {
    throw new Error('invalid evidence')
  }
  const ipv4Loopback = Object.getOwnPropertyDescriptor(report, 'loopback')?.value
  if (!['connected', 'timeout', 'denied'].includes(ipv4Loopback)) throw new Error('invalid evidence')
  return Object.freeze({
    platform: 'win32', arch: 'x64', siblingBoundary: 'observed', jobCleanup: 'observed',
    ipv4Loopback, networkIsolation: ipv4Loopback === 'connected' ? 'failed' : 'unverified',
  })
}
