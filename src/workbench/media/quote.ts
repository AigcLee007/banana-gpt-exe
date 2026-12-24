// Display only. The main process must independently price any billable request.
export function reserve(limit: number, usedAndHeld: number, credits?: number) {
  if (![limit, usedAndHeld].every(value => Number.isSafeInteger(value) && value >= 0)) return 'unknown'
  if (credits == null || !Number.isFinite(credits) || credits <= 0) return 'unknown'
  // Shift the decimal exponent before rounding so e.g. 2.007 never costs 2008 units.
  const [digits, exponent = '0'] = String(credits).split('e')
  const units = Math.ceil(Number(`${digits}e${Number(exponent) + 3}`))
  return units <= limit - usedAndHeld ? 'allow' : 'over'
}
