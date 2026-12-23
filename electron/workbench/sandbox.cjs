const required = {
  win32: ['restrictedToken', 'jobObject', 'filesystemBoundary', 'networkDenied'],
  darwin: ['seatbelt', 'processTree', 'filesystemBoundary', 'networkDenied'],
}
const bindings = ['runId', 'projectId', 'accountId']
const leaseLifetime = 10_000

function validBinding(value) {
  try {
    return value && Object.getPrototypeOf(value) === Object.prototype &&
      Object.keys(value).length === bindings.length &&
      bindings.every(key => {
        const field = Object.getOwnPropertyDescriptor(value, key)
        return field && Object.hasOwn(field, 'value') &&
          typeof field.value === 'string' && field.value.length > 0
      })
  } catch {
    return false
  }
}

function createSandbox({ platform = process.platform, now = Date.now, probe } = {}) {
  const platformChecks = required[platform]

  function attest(scope) {
    if (!platformChecks || !validBinding(scope) || typeof probe !== 'function') return null
    try {
      const result = probe({ ...scope, platform })
      const fields = [...bindings, 'platform', 'expiresAt', ...platformChecks].sort()
      const time = now()
      if (!result || Object.keys(result).sort().join('\0') !== fields.join('\0')) return null
      if (result.platform !== platform ||
          bindings.some(key => result[key] !== scope[key]) ||
          !Number.isSafeInteger(time) || !Number.isSafeInteger(result.expiresAt) ||
          result.expiresAt <= time || result.expiresAt - time > leaseLifetime ||
          platformChecks.some(key => result[key] !== true)) return null
      return result
    } catch {
      return null
    }
  }

  function acquire(scope) {
    if (!validBinding(scope)) return null
    const binding = Object.freeze({ ...scope })
    const initial = attest(binding)
    if (!initial) return null
    let active = true
    const lease = Object.freeze({
      authorize(current, tool) {
        if (!active || !validBinding(current) ||
            bindings.some(key => current[key] !== binding[key]) ||
            !['read', 'write', 'process'].includes(tool)) return false
        const fresh = attest(binding)
        if (!fresh || fresh.expiresAt <= now() ||
            Object.keys(initial).some(key => fresh[key] !== initial[key])) {
          active = false
          return false
        }
        return true
      },
      close() {
        active = false
      },
    })
    return lease
  }

  return Object.freeze({ acquire })
}

module.exports = { createSandbox }
