const { validH3, validH3Ids, validH3Submission } = require('./transport.cjs')
const { validLookup, validLocalId } = require('./h3Submit.cjs')
const { examples } = require('./simulations.cjs')
const { valid: validTask } = require('./taskAgent.cjs')
const { validView, validUndo, validDecision, validPolicy } = require('./codeSession.cjs')
const { validLocalCode, validStop } = require('./localCode.cjs')
function trusted(event, main) {
  return Boolean(main && !main.isDestroyed() && event.sender === main &&
    event.senderFrame && event.senderFrame === main.mainFrame &&
    event.senderFrame.url === 'app://local/index.html')
}

// The diagnostic bridge has no access to the project tools.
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
    startExample: args => args.length === 2 && validId(args[0]) && examples.has(args[1]),
    resumeExample: args => args.length === 1 && validId(args[0]),
    start: args => args.length === 1 && validRequest(args[0]),
    stop: args => args.length === 1 && validId(args[0]),
    replay: args => args.length === 2 && validId(args[0]) && Number.isSafeInteger(args[1]) && args[1] >= 0,
    decide: () => false,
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
const publicErrors = new Set(['DESKTOP_UNAVAILABLE','IMAGE_RESULT_UNKNOWN','H3_STORAGE_FAILED','H3_RESULT_UNKNOWN','BAD_CONTENT','VIDEO_TOO_LARGE','VIDEO_NOT_FOUND','VIDEO_REDIRECT','BAD_REQUEST','BAD_VIDEO','PROFILE_MISMATCH','BAD_CATALOG','NETWORK_ERROR','TIMEOUT','UNAUTHORIZED',
  'FORBIDDEN','QUOTA_HOLD_FAILED', 'INSUFFICIENT_BALANCE','RATE_LIMITED','STALE_PROFILE','AGENT_INTERRUPTED','NO_CREDENTIAL','CREDENTIAL_UNAVAILABLE','BAD_BALANCE','CONNECTION_CANCELLED',
  'BAD_AGENT_RESPONSE','AGENT_CANCELLED','MODEL_UNAVAILABLE','AGENT_SERVICE_UNAVAILABLE','AGENT_RESULT_UNKNOWN','PROJECT_UNAVAILABLE',
  'CODEX_UNAVAILABLE','AGENT_PRICE','AGENT_BUDGET','TOOL_USAGE_UNKNOWN','TOOL_BUDGET','BAD_TOOL_ARGUMENTS','BAD_TOOL_RESULT','TOOL_FAILED',
  'CHARGE_NOT_CONFIRMED','RESUME_PROJECT_CHANGED','CODE_FILE_UNAVAILABLE','CODE_WRITE_UNKNOWN','CODE_WRITE_CONFLICT','CODE_LOCAL_EDIT','CHECKPOINT_FAILED','TASK_CHANGED','CONTEXT_LIMIT',
  'AGENT_TASK_SWITCHED','AGENT_INCOMPLETE','AGENT_GATEWAY_ERROR'])

function registerConnection(ipc, getMain, getConnection) {
  const streams = new Map()
  const empty = args => args.length === 0
  const task = args => args.length === 2 && validId(args[0]) && validLocalId(args[1])
  const projectAction = validate => args => args.length === 3 && task(args.slice(0, 2)) && validate(args[2])
  const actions = {
    // Full payload validation happens in createSubmissions before any I/O.
    submitH3: ['submitH3', args => args.length === 1 && validLocalId(args[0]?.localId)],
    cancelH3: ['cancelH3', args => args.length === 1 && validLocalId(args[0])],
    imageAccount: ['imageAccount', empty],
    agentAccount: ['agentAccount', empty],
    taskProgress: ['taskProgress', task],
    taskTimeline: ['taskTimeline', task],
    submitTask: ['submitTask', args => args.length === 1 && validTask(args[0]) && validId(args[0].session)],
    submitAgentText: ['submitAgentText', args => args.length === 1 && validLocalId(args[0]?.localId)],
    cancelAgentText: ['cancelAgentText', args => args.length === 1 && validLocalId(args[0])],
    submitImage: ['submitImage', args => args.length === 1 && validLocalId(args[0]?.localId)],
    nextImage: ['nextImage', args => args.length === 1 && validLocalId(args[0])],
    cancelImage: ['cancelImage', args => args.length === 1 && validLocalId(args[0])],
    h3Account: ['h3Account', empty],
    h3Receipt: ['h3Receipt', args => args.length === 1 && validLookup(args[0])],
    protectH3: ['protectH3', args => args.length === 1 && validH3Submission(args[0])],
    reauthorizeH3: ['reauthorizeH3', args => args.length === 1 && validH3Ids(args[0])],
    sealH3: ['sealH3', args => args.length === 1 && validH3(args[0]) && Object.hasOwn(args[0], 'apiKey')],
    resumeH3: ['resumeH3', args => args.length === 1 && validH3(args[0])],
    downloadH3: ['downloadH3', args => args.length === 1 && validH3(args[0])],
    pollH3: ['pollH3', args => args.length === 1 && validH3(args[0])],
    connectionStatus: ['status', empty],
    openWorkspace: ['openWorkspace', empty],
    removeProjectAsset: ['removeProjectAsset', args => args.length === 4 && task(args.slice(0, 2)) &&
      validLocalId(args[2]) && typeof args[3] === 'string' && /^(image|media):[a-zA-Z0-9_-]{1,256}$/.test(args[3])],
    bindProjectAsset: ['bindProjectAsset', args => args.length === 6 && task(args.slice(0, 2)) &&
      validLocalId(args[2]) && ['images', 'media'].includes(args[3]) && validLocalId(args[4]) &&
      typeof args[5] === 'string' && /^[a-f0-9]{64}$/.test(args[5])],
    activeMediaScope: ['activeMediaScope', empty],
    creationDraft: ['creationDraft', args => args.length === 5 && task(args.slice(0,2)) && validLocalId(args[2]) &&
      ['image','video','plan','canvas'].includes(args[3]) && (args[4] === undefined || typeof args[4] === 'string' && args[4].length <= 300000)],
    officeDocument: ['officeDocument', args => args.length === 4 && task(args.slice(0, 2)) &&
      validLocalId(args[2]) && require('./documents/host.cjs').validate(args[3])],
    projectSkill: ['projectSkill', args => args.length === 4 && task(args.slice(0, 2)) &&
      validLocalId(args[2]) && ['status','grant','run','revoke','mcpConnect','mcpRun','mcpClose'].includes(args[3]?.kind)],
    projectDocuments: ['projectDocuments', args => args.length === 4 && task(args.slice(0, 2)) &&
      validLocalId(args[2]) && ['add','list','read','remove'].includes(args[3]?.kind)],
    listProjectAssets: ['listProjectAssets', args => args.length === 3 && task(args.slice(0, 2)) &&
      Number.isSafeInteger(args[2]) && args[2] >= 0],
    chooseProject: ['chooseProject', task],
    openFolderProject: ['openFolderProject', task],
    restoreProject: ['restoreProject', task],
    setProjectReading: ['setProjectReading', projectAction(value => value && Object.keys(value).length === 2 &&
      validId(value.selection) && typeof value.enabled === 'boolean')],
    codeView: ['codeView', projectAction(validView)],
    projectService: ['projectService', projectAction(value => !!value && validId(value.token) &&
      (value.action === 'input' ? Object.keys(value).length === 3 && typeof value.line === 'string' &&
        value.line.length > 0 && value.line.length <= 1024 && !/[\r\n\0]/.test(value.line) :
        Object.keys(value).length === 2 && ['status', 'stop', 'open', 'read', 'close'].includes(value.action)))],
    codePolicy: ['codePolicy', projectAction(validPolicy)],
    codeDecision: ['codeDecision', projectAction(validDecision)],
    desktopAction: ['desktopAction',projectAction(require('./tools/desktop.cjs').validDesktop)],
    runLocalCode: ['runLocalCode', projectAction(validLocalCode)],
    stopLocalCode: ['stopLocalCode', projectAction(validStop)],
    undoCode: ['undoCode', projectAction(validUndo)],
    previewProject: ['previewProject', task],
    releaseProject: ['releaseProject', task],
    leaveWorkspace: ['leaveWorkspace', args => args.length === 1 && validId(args[0])],
    saveWorkspace: ['saveWorkspace', args => args.length === 2 && validLocalId(args[0])],
    saveReply: ['saveReply', args => args.length === 3 && validId(args[0]) && validLocalId(args[1]) &&
      Number.isSafeInteger(args[2]?.count) && Number.isSafeInteger(args[2]?.offset)],
    saveDraft: ['saveDraft', args => args.length === 3 && validLocalId(args[0]) && validLocalId(args[1]) &&
      typeof args[2] === 'string' && args[2].length <= 2097152],
    textOptions: ['textOptions', args => args.length === 1 && validLocalId(args[0])],
    connect: ['connect', args => args.length === 1 && typeof args[0] === 'string' && args[0].length <= 8192],
    importProfile: ['importProfile', args => args.length === 1 && typeof args[0] === 'string' && args[0].length <= 8192],
    disconnect: ['disconnect', empty],
    cancelConnect: ['cancelConnect', empty],
    refreshModels: ['refresh', empty],
    queryBalance: ['queryBalance', empty],
    listModels: ['listModels', args => {
      const req = args[0]
      return args.length === 1 && req?.profileId === 'workbench' && !Array.isArray(req) &&
        Object.keys(req).every(k => k === 'profileId' || k === 'refresh') &&
        (!Object.hasOwn(req, 'refresh') || typeof req.refresh === 'boolean')
    }],
  }
  actions.bindGeneratedAsset = actions.bindProjectAsset
  for (const [channel, [method, validate]] of Object.entries(actions)) {
    ipc.handle('workbench:' + channel, async (event, ...args) => {
      if (!trusted(event, getMain()) || !validate(args)) throw Error('WORKBENCH_DENIED')
      try {
        const frame = event.senderFrame
        const origin = { windowId: event.sender.id, current: () => trusted(event, getMain()) && event.senderFrame === frame }
        if(method==='desktopAction'){
          const result=await getConnection().desktopAction(...args,origin,state=>{
            if(!origin.current())throw Error('STALE_PROFILE')
            frame.send('workbench:desktopProgress',args[0],args[1],state)
          })
          if(!origin.current())throw Error('STALE_PROFILE')
          return result
        }
        if (method === 'runLocalCode') {
          const send = state => {
            if (!origin.current()) throw Error('STALE_PROFILE')
            frame.send('workbench:localCodeState', args[2].localId, state)
          }
          const result = await getConnection().runLocalCode(...args, send, {...origin,source:frame})
          if (!origin.current()) throw Error('STALE_PROFILE')
          return result
        }
        if (method === 'codeView' || method === 'projectService' || method === 'codePolicy' || method === 'codeDecision' || method === 'undoCode' || method === 'stopLocalCode') {
          const connection = getConnection()
          const result = method === 'codeView' ? await connection.codeView(...args) : await connection[method](...args, origin)
          if (!origin.current()) throw Error('STALE_PROFILE')
          return result
        }
        if (method === 'bindProjectAsset') {
          const [session, task, project, storage, id, digest] = args
          const granted = getConnection().consumeGenerated(session, task, project, storage, digest)
          if (channel === 'bindGeneratedAsset' && !granted) throw Error('BAD_REQUEST')
          const assetId = (storage === 'images' ? 'image:' : 'media:') + id
          return await getConnection().bindProjectAsset(session, task, project, assetId, async () => {
            const { verifyLocal } = require('./media/verify.cjs')
            const asset = await verifyLocal(frame, storage, id, digest, granted?.signal ? {owner:granted.owner, project} : undefined)
            if (!origin.current()) throw Error('STALE_PROFILE')
            return asset
          }, granted)
        }
        if (method === 'submitTask' || method === 'submitAgentText') {
          const [job] = args
          const emit = channel => value => {
            if (!origin.current()) throw Error('STALE_PROFILE')
            frame.send('workbench:' + channel, job.localId, value)
          }
          if (method === 'submitTask') return await getConnection().submitTask(job, emit('taskDelta'), emit('taskState'), origin)
          return await getConnection().submitAgentText(job, emit('agentDelta'))
        }
        if (['submitImage','nextImage','downloadH3'].includes(method)) {
          const connection = getConnection()
          const id = method === 'submitImage' ? args[0].localId : args[0]
          let scope = method === 'nextImage' ? streams.get(id) : connection.generationScope?.()
          if (method === 'submitImage' && args[0].origin) {
            const {origin, ...job} = args[0]
            scope = connection.queueOrigin(origin)
            args[0] = job
          }
          const result = await connection[method](...args)
          if (method !== 'downloadH3') {
            if (result?.partial) streams.set(id,scope)
            else streams.delete(id)
            if (streams.size > 64) streams.delete(streams.keys().next().value)
          }
          if (scope && !result?.partial) {
            if (result?.b64) connection.rememberGenerated(scope, 'images', Buffer.from(result.b64, 'base64'))
            for (const frame of result?.images ?? []) connection.rememberGenerated(scope, 'images', Buffer.from(frame.b64, 'base64'))
            if (result?.bytes) connection.rememberGenerated(scope, 'media', result.bytes)
          }
          return result
        }
        if (method === 'cancelImage') streams.delete(args[0])
        return await getConnection()[method](...args)
      } catch (error) {
        throw Error(publicErrors.has(error?.message) ? error.message : 'CONNECTION_FAILED')
      }
    })
  }
}
module.exports = { register, registerConnection, trusted }
