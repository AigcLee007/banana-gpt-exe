function trusted(event, main) {
  return Boolean(main && !main.isDestroyed() && event.sender === main &&
    event.senderFrame && event.senderFrame === main.mainFrame &&
    event.senderFrame.url === 'app://local/index.html')
}

// Only the virtual, no-input diagnostic exists until profiles and grants are wired.
const diagnostic = {
  profileId: 'local', projectId: 'virtual', threadId: 'diagnostics',
  modelId: 'local-check', mode: 'chat', permission: 'readOnly', input: '',
}
function validId(id) {
  return typeof id === 'string' && id.length === 36 &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)
}
function validRequest(req) {
  return req && typeof req === 'object' && !Array.isArray(req) &&
    Object.keys(req).length === Object.keys(diagnostic).length + 1 &&
    Object.hasOwn(req, 'runId') && validId(req.runId) &&
    Object.entries(diagnostic).every(([key, value]) => Object.hasOwn(req, key) && req[key] === value)
}
function register(ipc, getMain, getRuntime) {
  const validators = {
    start: args => args.length === 1 && validRequest(args[0]),
    stop: args => args.length === 1 && validId(args[0]),
    replay: args => args.length === 2 && validId(args[0]) && Number.isSafeInteger(args[1]) && args[1] >= 0,
    decide: () => false,
    chooseProject: () => false,
  }
  for (const [method, valid] of Object.entries(validators)) {
    ipc.handle('workbench:' + method, (event, ...args) => {
      if (!trusted(event, getMain()) || !valid(args)) throw new Error('WORKBENCH_DENIED')
      try {
        return getRuntime()[method](...args)
      } catch {
        throw new Error('WORKBENCH_UNAVAILABLE')
      }
    })
  }
}
module.exports = { register, trusted }
