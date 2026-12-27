// Advisory only. Inspect the authorized post-write text in memory, never open
// another file or store source in a checkpoint. Unknown projections are skipped.
const identifier = node => node?.type === 'Identifier' ? node.name : undefined
const property = node => node?.type === 'MemberExpression' && !node.computed ? identifier(node.property) : undefined
const internal = /version|password|token|key|secret|credential|private|internal|auth|cookie|session|signature|^_/i
function collect(source, path) {
  if (source.length > 256 * 1024 || !/\.[cm]?[jt]sx?$/i.test(path) || /(^|\/)(__tests__|tests?)\/|\.(spec|test)\./i.test(path)) return []
  const plugins = /\.[cm]?tsx?$/i.test(path) ? ['typescript'] : []
  if (!/\.[cm]?ts$/i.test(path)) plugins.push('jsx')
  const { program } = require('@babel/parser').parse(source, { sourceType: 'unambiguous', plugins, attachComment: false })
  const shapes = [], stack = [program]
  for (let count = 0; stack.length && count < 40000 && shapes.length < 48; count++) {
    const node = stack.pop()
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) { for (const child of value) if (child?.type) stack.push(child) }
      else if (value?.type) stack.push(value)
    }
    if (node.type !== 'CallExpression') continue
    const method = property(node.callee)
    if (!['map', 'push'].includes(method)) continue
    const collection = property(node.callee.object) || identifier(node.callee.object)
    const arg = node.arguments[0]
    const object = method === 'push' ? arg : arg?.body
    if (!collection || collection.length > 64 || internal.test(collection) || object?.type !== 'ObjectExpression') continue
    const props = object.properties
    if (props.length > 48 || props.some(p => p.type !== 'ObjectProperty' || p.computed || !identifier(p.key))) continue
    const fields = props.map(p => p.key.name).filter(k => k.length <= 64 && !internal.test(k))
    // Count a destructured input only when its local binding reaches the output.
    const aliases = new Map()
    const param = arg?.params?.[0]
    if (method === 'map' && param?.type === 'ObjectPattern') {
      for (const binding of param.properties) {
        if (binding.computed || !identifier(binding.key) || !identifier(binding.value)) continue
        aliases.set(binding.value.name, binding.key.name)
      }
    }
    // Account for explicit aliases and simple transformations such as items.at(-1).
    const used = new Set(fields)
    for (const { value } of props) {
      const input = value.type === 'CallExpression' ? value.callee.object : value
      const key = property(input) || aliases.get(identifier(input)) || identifier(input)
      if (key) used.add(key)
    }
    shapes.push({ collection, method, fields, used, line: object.loc.start.line })
  }
  return shapes
}
function fieldReview() {
  const files = new Map()
  function observe(path, source, version) {
    files.delete(path)
    try {
      const shapes = collect(source, path)
      if (shapes.length) files.set(path, { version, shapes })
      if (files.size > 24) files.delete(files.keys().next().value)
    } catch { /* Unsupported syntax must never turn a completed edit into a failure. */ }
  }
  function candidates() {
    const result = []
    for (const [from, producer] of files) for (const a of producer.shapes) {
      if (a.method !== 'push') continue
      for (const [to, consumer] of files) {
        if (from === to) continue
        for (const b of consumer.shapes) {
          if (b.method !== 'map' || b.collection !== a.collection) continue
          const missing = a.fields.filter(k => !b.used.has(k))
          if (!missing.length || a.fields.length - missing.length < 2) continue
          result.push({ from, to, line: b.line, collection: a.collection, missing: missing.slice(0, 4) })
          if (result.length >= 3) return result
        }
      }
    }
    return result
  }
  return { observe, candidates, invalidate(path, version) {
    if (files.get(path)?.version !== version) files.delete(path)
  } }
}
module.exports = { fieldReview }
