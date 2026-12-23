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

function createSandbox({ platform = process.platform, now = Date.now, monotonic = () => performance.now(), probe } = {}) {
  const platformChecks = typeof platform === 'string' && Object.hasOwn(required, platform) && required[platform]

  function attest(scope) {
    if (!platformChecks || !validBinding(scope) || typeof probe !== 'function') return null
    try {
      const result = probe({ ...scope, platform })
      const fields = [...bindings, 'platform', 'expiresAt', ...platformChecks]
      if (!result || Reflect.ownKeys(result).length !== fields.length ||
          fields.some(key => !Object.hasOwn(Object.getOwnPropertyDescriptor(result, key) ?? {}, 'value'))) return null
      const { expiresAt } = result
      if (result.platform !== platform ||
          bindings.some(key => result[key] !== scope[key]) ||
          platformChecks.some(key => result[key] !== true)) return null
      const time = now()
      const ticks = monotonic()
      if (!Number.isSafeInteger(time) || !Number.isSafeInteger(expiresAt) ||
          !Number.isFinite(ticks) || ticks < 0 ||
          expiresAt <= time || expiresAt - time > leaseLifetime) return null
      return { expiresAt, time, ticks }
    } catch {
      return null
    }
  }

  function acquire(scope) {
    if (!validBinding(scope)) return null
    const binding = Object.freeze({ ...scope })
    const initial = attest(binding)
    if (!initial) return null
    let last = initial
    let active = true
    const lease = Object.freeze({
      authorize(current, tool) {
        if (!active || !validBinding(current) ||
            bindings.some(key => current[key] !== binding[key]) ||
            !['read', 'write', 'process'].includes(tool)) return false
        const fresh = attest(binding)
        if (!active || !fresh || fresh.expiresAt !== initial.expiresAt ||
            fresh.time < last.time || fresh.ticks < last.ticks ||
            fresh.ticks - initial.ticks >= initial.expiresAt - initial.time) {
          active = false
          return false
        }
        last = fresh
        return true
      },
      readBudgetMs(current) {
        if (!lease.authorize(current, 'read')) return 0
        const wallRemaining = initial.expiresAt - last.time
        const elapsed = last.ticks - initial.ticks
        return Math.floor(Math.min(wallRemaining, initial.expiresAt - initial.time - elapsed))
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
