const { createImages } = require('./imageSubmit.cjs')
const { createAgentText } = require('./agentText.cjs')
const { createTaskAgent } = require('./taskAgent.cjs')
const { origin, fetchModels, fetchBalance, fetchH3, fetchH3Content, validH3, validH3Ids, validH3Submission } = require('./transport.cjs')
const { createSubmissions } = require('./h3Submit.cjs')
const { createDirectory } = require('./providers/directory.cjs')
const { chooseProject, createProjectSelection } = require('./projects.cjs')
const { describeProject } = require('./codeSession.cjs')

const { classic, textRoutes } = require('./providers/textRoutes.cjs')
const scope = { origin, profileId: 'workbench' }
const display = item => item && ({ mask: item.mask, persistent: item.persistent })

function sourceFor(task) {
  const binding = JSON.stringify([task.profileId, task.localId, task.remoteId])
  return 'h3:' + require('node:crypto').createHash('sha256').update(binding).digest('hex')
}

// Never infer protocols from model names. Populate verified only after gateway qualification.
function createConnection({ vault, request = globalThis.fetch, verified = require('./providers/verified.cjs'), preview = false, core, revoke, folder, projectAssets, bindAsset, removeAsset, waitForProfileStorage }) {
  // Legacy video recovery is independent of the workbench login. Never substitute
  // the active login for the original task key or persist new keys on auto-resume.
  const candidates = preview ? require('./providers/preview.cjs').filter(x => !verified.some(v => v.modelId === x.modelId)) : []
  const routes = textRoutes([...verified, ...candidates])
  const recovery = new AbortController()
  const videoResults = new Map()
  function legacyKey(task) {
    if (!validH3(task) || task.profileId === 'portal-managed') throw Error('BAD_REQUEST')
    if (task.sealedH3) return vault.openTask(sourceFor(task), task.sealedH3)
    const frozen = vault.frozen(scope, sourceFor(task))
    if (frozen !== null && frozen !== task.apiKey) throw Error('PROFILE_MISMATCH')
    return frozen ?? task.apiKey
  }
  function authorizeH3(task) {
    if (!validH3(task)) throw Error('BAD_REQUEST')
    const active = current()
    if (!active) throw Error('NO_CREDENTIAL')
    if (!active.persistent) throw Error('CREDENTIAL_UNAVAILABLE')
    const apiKey = vault.resolve({ ...scope, credentialRef: active.credentialRef })
    if (apiKey !== legacyKey(task)) throw Error('PROFILE_MISMATCH')
    return { active, apiKey }
  }
  let controller = new AbortController()
  let pendingLogin = null
  let account = new AbortController()
  let seed = null
  let authorized = 0
  let previewNames = []
  const current = () => vault.latest(scope)
  const directory = createDirectory(
    id => id === scope.profileId && current()?.credentialRef,
    async (_id, revision) => {
      const signal = controller.signal
      const allowed = seed?.revision === revision ? seed.allowed :
        await fetchModels(vault.resolve({ ...scope, credentialRef: revision }), request, signal)
      if (signal.aborted) throw Error('STALE_PROFILE')
      authorized = allowed.length
      if (preview) {
        const ids = new Set(allowed.map(row => row.id))
        previewNames = candidates.filter(row => ids.has(row.modelId)).map(row => row.displayName)
      }
      return { allowed, verified }
    },
  )

  // A renderer selection is valid for this login only. Never expose a vault reference.
  const selections = new Map()
  function selectedKey(kind, accountId) {
    const selection = selections.get(kind)
    if (!selection || selection.accountId !== accountId ||
        current()?.credentialRef !== selection.ref) throw Error('STALE_PROFILE')
    return vault.resolve({ ...scope, credentialRef: selection.ref })
  }
  async function selectAccount(kind) {
    const active = current()
    if (!active) throw Error('NO_CREDENTIAL')
    if (!active.persistent) throw Error('CREDENTIAL_UNAVAILABLE')
    const key = vault.resolve({ ...scope, credentialRef: active.credentialRef })
    if (kind === 'h3') vault.sealTask('h3:account-check', key)
    if (selections.get(kind)?.ref !== active.credentialRef) {
      selections.set(kind, { ref: active.credentialRef, accountId: require('node:crypto').randomUUID() })
    }
    return { accountId: selections.get(kind).accountId, mask: active.mask }
  }

  function resetRequests(reason) {
    selections.clear()
    controller.abort(reason)
    controller = new AbortController()
    seed = null
    authorized = 0
    previewNames = []
    directory.clear(scope.profileId)
  }

  let workspace = null
  function release(owner) {
    const previous = owner.selection
    owner.selection = null
    owner.picker = null
    owner.pending = null
    owner.stagedFolder = null
    owner.paused = false
    owner.previewing = null
    previous?.close()
  }
  function pickerFor(owner) {
    if (!folder || owner.pending || owner.previewing || !owner.toolScope) throw Error('PROJECT_UNAVAILABLE')
    if (!owner.picker) {
      const dialog = { showOpenDialog: async options => {
        const result = await folder.dialog.showOpenDialog(options)
        owner.canceled = result.canceled === true
        return result
      } }
      owner.selection?.close()
      owner.picker = owner.selection = createProjectSelection({ dialog, userData: folder.userData,
        runSignal: owner.toolScope.signal, accountSignal: account.signal })
    }
    return owner.picker
  }
  function setTask(owner, data) {
    const projects = new Set(data?.projects?.filter(p => !p.archived).map(p => p.id))
    owner.projectIds = new Set(data?.projects?.map(p => p.id))
    owner.liveTasks = new Set(data?.tasks.filter(t => !t.archived && projects.has(t.project))
      .map(t => JSON.stringify([t.project, t.id])))
    const task = data?.tasks.find(t => t.id === data.active)
    if (task && owner.task === task.id && owner.project === task.project) return
    const previous = owner.toolScope
    owner.mcp?.client.close()
    owner.mcp = undefined
    owner.skillRun?.abort()
    owner.generated = new Map()
    owner.documentSkill = task ? require('./skills.cjs').documentSkill(ref =>
      owner.storage.documents(task.project, task.id, { kind: 'read', ref })) : undefined
    owner.toolScope = task ? new AbortController() : null
    owner.task = task?.id
    owner.project = task?.project
    previous?.abort('task-change')
    release(owner)
  }
  function closeWorkspace() {
    const previous = workspace
    workspace = null
    selections.delete('text')
    previous?.lifetime.abort()
    if (previous) setTask(previous, null)
  }
  function activeStorage(session) {
    if (!workspace || workspace.session !== session || workspace.ref !== current()?.credentialRef) throw Error('STALE_PROFILE')
    return workspace.storage
  }
  // A queued image may finish after navigation. Only its exact output digest can be
  // linked to the original task. Never expose a background read or edit capability.
  function queueOrigin({session,task,project}) {
    const storage=activeStorage(session)
    if (!workspace.liveTasks.has(JSON.stringify([project,task]))) throw Error('STALE_PROFILE')
    return {session,task,project,owner:storage.mediaPartition,signal:workspace.lifetime.signal}
  }
  function endAccountLifetime() {
    closeWorkspace()
    account.abort()
    account = new AbortController()
  }

  function invalidate(reason) {
    pendingLogin?.abort()
    resetRequests(reason)
    endAccountLifetime()
  }

  async function refresh() {
    const signal = controller.signal
    const models = await directory.listModels({ profileId: scope.profileId, refresh: true })
    if (signal.aborted) throw Error('STALE_PROFILE')
    return { ...display(current()), authorized, models, ...(preview && { previewNames: [...previewNames] }) }
  }

  // Include pending sandbox and stdio work in the updater's main-process
  // guard, even while the renderer reports idle or changes projects.
  let pendingTools = 0
  async function trackTool(start) {
    pendingTools++
    try { return await start() } finally { pendingTools-- }
  }
  const { agentsFor, ...agent } = createTaskAgent({
    routes, core, previewIds: new Set(candidates.map(row => row.modelId)), selected: id => selectedKey('text', id),
    projectAssets, confirmSite: options => folder?.confirmSite?.(options),
    confirmCharge: options => folder?.confirmCharge?.(options),
    confirmPolicy: options => folder?.confirmPolicy?.(options),
    confirmUndo: options => folder?.confirmUndo?.(options),
    async authorize(accountId, model, signal) {
      const allowed = await fetchModels(selectedKey('text', accountId), request, signal)
      if (!allowed.some(item => item.id === model)) throw Error('MODEL_UNAVAILABLE')
    },
    scope(session, task) {
      const storage = activeStorage(session)
      if (!workspace.toolScope || workspace.task !== task) throw Error('STALE_PROFILE')
      const owner = workspace
      return { storage, project: owner.project, signal: owner.toolScope.signal, lifetime: owner.lifetime.signal,
        folder() {
          activeStorage(session)
          if (owner !== workspace || task !== owner.task || owner.pending || !owner.picker) throw Error('PROJECT_UNAVAILABLE')
          return { ...owner.picker.current(), paused: owner.paused, key: vault.resolve({ ...scope, credentialRef: owner.ref }) }
        } }
    },
  })
  return {
    ...agent,
    hasActiveTasks: () => pendingTools > 0 || agent.hasActiveTasks(),
    principal: () => current()?.credentialRef ?? 'local',
    exampleTask() {
      if (!workspace?.toolScope) return undefined
      return { projectId: workspace.project, threadId: 'task:' + workspace.task, signal: workspace.toolScope.signal }
    },
    accountSignal: () => !recovery.signal.aborted && current() ? account.signal : null,
    status: () => display(current()),
    openWorkspace() {
      closeWorkspace()
      const active = current()
      if (!active) throw Error('NO_CREDENTIAL')
      if (!active.persistent) throw Error('CREDENTIAL_UNAVAILABLE')
      const storage = vault.workspace(scope)
      const data = storage.read()
      const session = require('node:crypto').randomUUID()
      workspace = { storage, session, lifetime: new AbortController(), ref: active.credentialRef }
      setTask(workspace, data)
      const folders = [...(storage.projectFolders?.() ?? [])].filter(([id]) => workspace.projectIds.has(id))
        .map(([id, binding]) => ({ id, label: require('node:path').basename(binding.root) }))
      return { session, data, mediaPartition: storage.mediaPartition, ...(folders.length && { folders }) }
    },
    // Main-process metadata checks only. The renderer cannot supply a path or
    // invoke this selector, and no existing grant survives a task switch.
    projectSelection(session, task, { dialog, userData, runSignal }) {
      activeStorage(session)
      const owner = workspace
      if (!task || task !== owner.task) throw Error('STALE_PROFILE')
      release(owner)
      if (workspace !== owner || task !== owner.task) throw Error('STALE_PROFILE')
      owner.selection = createProjectSelection({ dialog, userData, runSignal, accountSignal: account.signal })
      return owner.selection
    },
    activeMediaScope() {
      if (!workspace?.toolScope || workspace.ref !== current()?.credentialRef) return null
      return { owner: workspace.storage.mediaPartition, project: workspace.project }
    },
    queueOrigin,
    generationScope() { return workspace?.toolScope?.signal },
    rememberGenerated(signal, storage, bytes) {
      if (signal?.signal && storage==='images') {
        if (signal.signal.aborted || signal.signal!==workspace?.lifetime.signal) return
        const receipts=workspace.receipts ??= new Map()
        const digest=require('node:crypto').createHash('sha256').update(bytes).digest('hex')
        receipts.set(JSON.stringify([signal.project,signal.task,digest]),Date.now()+120000)
        if (receipts.size>64) receipts.delete(receipts.keys().next().value)
        return
      }
      if (!signal || signal.aborted || signal !== workspace?.toolScope?.signal) return
      const grants = workspace.generated
      const digest = require('node:crypto').createHash('sha256').update(bytes).digest('hex')
      grants.set(storage + digest, Date.now() + 120000)
      if (grants.size > 32) grants.delete(grants.keys().next().value)
    },
    consumeGenerated(session, task, project, storage, digest) {
      activeStorage(session)
      if (storage==='images' && workspace.receipts) {
        const receipt=JSON.stringify([project,task,digest])
        const expiry=workspace.receipts.get(receipt)
        workspace.receipts.delete(receipt)
        if (expiry>Date.now()) return queueOrigin({session,task,project})
      }
      if (task !== workspace.task || project !== workspace.project) return false
      const key = storage + digest
      const expiry = workspace.generated.get(key)
      workspace.generated.delete(key)
      return expiry > Date.now()
    },
    creationDraft(session, task, project, kind, value) {
      const storage = activeStorage(session)
      if (!task || task !== workspace.task || !project || project !== workspace.project) throw Error('STALE_PROFILE')
      return storage.creationDraft(project, task, kind, value)
    },
    projectSkill(session, task, project, action) {
      activeStorage(session)
      if (!task || task !== workspace.task || !project || project !== workspace.project ||
          !workspace.liveTasks.has(JSON.stringify([project, task]))) throw Error('STALE_PROFILE')
      if (['mcpConnect','mcpRun','mcpClose'].includes(action?.kind)) {
        const owner = workspace
        if (owner.documentSkill({kind:'status'})?.token !== action.token || !action.token) throw Error('STALE_PROFILE')
        if (action.kind === 'mcpConnect') {
          if (Object.keys(action).sort().join(',') !== 'kind,token') throw Error('BAD_REQUEST')
          owner.mcp?.client.close()
          const client = require('./mcp.cjs').connect(owner.skillRun.signal)
          const id = require('node:crypto').randomUUID()
          owner.mcp = {client,id}
          return trackTool(()=>client.ready).then(name=>{
            if (owner.mcp?.id !== id || !client.active()) throw Error('STALE_PROFILE')
            return {id,name}
          })
        }
        const current = owner.mcp
        if (!current || !current.client.active() || current.id !== action.id ||
            Object.keys(action).sort().join(',') !== 'id,kind,token') throw Error('STALE_PROFILE')
        if (action.kind === 'mcpClose') {
          current.client.close()
          owner.mcp = undefined
          return null
        }
        const docs = owner.documentSkill({kind:'run', token:action.token})
        return trackTool(()=>current.client.run(docs,['aittco-local-text/text_statistics'])).then(result=>{
          activeStorage(session)
          if (owner.mcp !== current || !current.client.active()) throw Error('STALE_PROFILE')
          return result
        })
      }
      const result = workspace.documentSkill(action)
      if (action.kind === 'grant' || action.kind === 'revoke') {
        workspace.skillRun?.abort()
        workspace.skillRun = action.kind === 'grant' ? new AbortController() : undefined
      }
      return result
    },
    async officeDocument(session, task, project, action) {
      activeStorage(session)
      const current = workspace
      if (!task || task !== current.task || !project || project !== current.project ||
          !current.liveTasks.has(JSON.stringify([project,task]))) throw Error('STALE_PROFILE')
      const exporting = action.kind === 'export'
      const docs = exporting ? current.documentSkill({kind:'run',token:action.token}) : undefined
      const signal = exporting ? current.skillRun.signal : current.toolScope.signal
      const result = await trackTool(()=>require('./documents/host.cjs').convert(action, docs, signal))
      activeStorage(session)
      if (signal.aborted || !current.liveTasks.has(JSON.stringify([project,task]))) throw Error('STALE_PROFILE')
      return result
    },
    projectDocuments(session, task, project, action) {
      const storage = activeStorage(session)
      if (!task || task !== workspace.task || !project || project !== workspace.project) throw Error('STALE_PROFILE')
      const result = storage.documents(workspace.project, workspace.task, action)
      if (action.kind === 'remove' && result) {
        const grant = workspace.documentSkill({kind:'status'})
        if (grant?.refs.includes(action.ref)) {
          workspace.documentSkill({kind:'revoke', token:grant.token})
          workspace.skillRun?.abort()
        }
      }
      return result
    },
    listProjectAssets(session, task, page) {
      activeStorage(session)
      if (!task || task !== workspace.task || !workspace.project) throw Error('STALE_PROFILE')
      return projectAssets(page)
    },
    removeProjectAsset(session, task, project, id) {
      activeStorage(session)
      if (!task || task !== workspace.task || !project || project !== workspace.project) throw Error('STALE_PROFILE')
      return removeAsset(id)
    },
    bindProjectAsset(session, task, project, id, verify, receipt) {
      if (receipt?.signal && receipt.session===session && receipt.task===task && receipt.project===project && id.startsWith('image:')) {
        return bindAsset(id,verify,()=>{
          const origin=queueOrigin(receipt)
          return {projectId:project,threadId:'task:'+task,signal:origin.signal}
        })
      }
      activeStorage(session)
      if (!task || task !== workspace.task || !project || project !== workspace.project) throw Error('STALE_PROFILE')
      return bindAsset(id, verify)
    },
    // The sidebar opens a saved project, or stages a new folder for the
    // next matching project creation. The old project is never rebound.
    async openFolderProject(session, task) {
      const storage = activeStorage(session)
      const owner = workspace
      if (!task || task !== owner.task) throw Error('STALE_PROFILE')
      if (!folder || owner.pending || owner.previewing) throw Error('PROJECT_UNAVAILABLE')
      const ticket = owner.pending = Symbol()
      owner.stagedFolder = null
      let canceled = false, project
      try {
        project = await chooseProject({ showOpenDialog: async options => {
          const result = await folder.dialog.showOpenDialog(options)
          canceled = result.canceled === true
          return result
        } }, folder.userData, () => owner.pending === ticket)
        activeStorage(session)
        if (owner.pending !== ticket || owner.task !== task) throw Error('STALE_PROFILE')
        if (canceled) return null
        if (!project) throw Error('PROJECT_UNAVAILABLE')
        const binding = project.directory()
        for (const [id, saved] of storage.projectFolders()) {
          if (owner.projectIds.has(id) && saved.root === binding.root && saved.original === binding.original)
            return { id, label: project.label }
        }
        const id = require('node:crypto').randomUUID()
        owner.stagedFolder = { id, binding }
        return { id, label: project.label }
      } finally {
        project?.revoke()
        if (owner.pending === ticket) owner.pending = null
      }
    },
    async chooseProject(session, task) {
      const storage = activeStorage(session)
      const owner = workspace
      if (!task || task !== owner.task) throw Error('STALE_PROFILE')
      const picker = pickerFor(owner)
      owner.pending = picker
      try {
        const chosen = await picker.choose()
        activeStorage(session)
        if (owner.picker !== picker || owner.task !== task) throw Error('STALE_PROFILE')
        if (!chosen && !owner.canceled) throw Error('PROJECT_UNAVAILABLE')
        if (!chosen) return null
        try {
          const result = describeProject(chosen.project)
          storage.saveProjectFolder?.(owner.project, chosen.project.directory())
          owner.paused = false
          return result
        } catch (error) {
          release(owner)
          throw error
        }
      } finally {
        if (owner.pending === picker) owner.pending = null
      }
    },
    async restoreProject(session, task) {
      const storage = activeStorage(session)
      const owner = workspace
      if (!task || task !== owner.task) throw Error('STALE_PROFILE')
      const saved = storage.projectFolders().get(owner.project)
      if (!saved) return null
      const picker = pickerFor(owner)
      const selected = picker.restore(saved)
      if (!selected) {
        release(owner)
        storage.saveProjectFolder(owner.project, null)
        throw Error('PROJECT_UNAVAILABLE')
      }
      owner.paused = saved.paused === true
      return { ...describeProject(selected.project), ...(owner.paused && { paused: true }) }
    },
    async setProjectReading(session, task, { selection, enabled }) {
      const storage = activeStorage(session)
      const owner = workspace
      if (!task || task !== owner.task) throw Error('STALE_PROFILE')
      if (!owner.picker || owner.pending || owner.previewing || typeof enabled !== 'boolean') throw Error('PROJECT_UNAVAILABLE')
      const { project } = owner.picker.current()
      if (selection !== project.projectId) throw Error('PROJECT_UNAVAILABLE')
      storage.saveProjectFolder(owner.project, { ...project.directory(), paused: !enabled })
      return this.restoreProject(session, task)
    },
    async previewProject(session, task) {
      activeStorage(session)
      const owner = workspace
      if (owner.task !== task) throw Error('STALE_PROFILE')
      const picker = owner.picker
      if (!picker || owner.pending || owner.previewing) throw Error('PROJECT_UNAVAILABLE')
      owner.previewing = picker
      try {
        const result = await picker.preview()
        activeStorage(session)
        if (owner.picker !== picker || owner.task !== task) throw Error('STALE_PROFILE')
        return result
      } catch (error) {
        if (owner.picker === picker) release(owner)
        throw error
      } finally {
        if (owner.previewing === picker) owner.previewing = null
      }
    },
    releaseProject(session, task) {
      const storage = activeStorage(session)
      if (workspace.task !== task) throw Error('STALE_PROFILE')
      storage.saveProjectFolder?.(workspace.project, null)
      release(workspace)
    },
    // Main-process only. A switch away and back must not revive an old run.
    toolScope(session, task) {
      activeStorage(session)
      if (!workspace.toolScope || workspace.task !== task) throw Error('STALE_PROFILE')
      return workspace.toolScope.signal
    },
    leaveWorkspace(session) {
      if (workspace?.session === session) closeWorkspace()
    },
    saveWorkspace(session, data) {
      const storage = activeStorage(session)
      const owner = workspace
      try {
        const pending = owner.stagedFolder
        const attach = pending && !owner.projectIds.has(pending.id) &&
          data?.tasks?.some(t => t.id === data.active && t.project === pending.id)
        storage.write(data, attach ? pending : undefined)
      } catch (error) {
        setTask(owner, null)
        throw error
      }
      setTask(owner, data)
    },
    saveDraft(session, id, draft) {
      activeStorage(session).writeDraft(id, draft)
    },
    saveReply(session, id, patch) {
      activeStorage(session).writeReply(id, patch)
    },
    async queryBalance() {
      const active = current()
      if (!active) throw Error('NO_CREDENTIAL')
      const signal = AbortSignal.any([controller.signal, account.signal])
      const key = vault.resolve({ ...scope, credentialRef: active.credentialRef })
      let result
      try {
        result = await fetchBalance(key, request, signal)
      } catch (error) {
        if (signal.aborted) throw Error('STALE_PROFILE')
        throw error
      }
      if (signal.aborted || current()?.credentialRef !== active.credentialRef) throw Error('STALE_PROFILE')
      return result
    },
    importProfile(key) {
      return this.connect(key, true)
    },
    cancelConnect() {
      if (!pendingLogin || pendingLogin.signal.aborted) return false
      pendingLogin.abort('cancel')
      return true
    },
    async connect(key, requirePersistent = false) {
      pendingLogin?.abort()
      const login = pendingLogin = new AbortController()
      const { signal } = login
      let previous, allowed
      let unchanged = false
      try {
        allowed = await fetchModels(key, request, signal)
        signal.throwIfAborted()
        try {
          previous = current()
          unchanged = Boolean(previous && (!requirePersistent || previous.persistent) &&
            vault.resolve({ ...scope, credentialRef: previous.credentialRef }) === key)
        } catch (error) {
          // A damaged prior version must not block saving a freshly verified replacement.
          if (requirePersistent || error?.message !== 'CREDENTIAL_UNAVAILABLE') throw error
        }
        if (!unchanged && waitForProfileStorage) {
          await waitForProfileStorage(signal)
          signal.throwIfAborted()
        }
      } catch (error) {
        if (signal.aborted) throw Error(signal.reason === 'cancel' ? 'CONNECTION_CANCELLED' : 'STALE_PROFILE')
        throw error
      } finally {
        if (pendingLogin === login) pendingLogin = null
      }
      const item = unchanged ? previous : vault.save({ ...scope, apiKey: key }, requirePersistent)
      if (!unchanged) {
        resetRequests()
        endAccountLifetime()
        revoke()
      }
      const catalog = seed = { revision: item.credentialRef, allowed }
      try {
        const result = await refresh()
        return unchanged ? { ...result, unchanged: true } : result
      } finally {
        if (seed === catalog) seed = null
      }
    },
    h3Account: () => selectAccount('h3'),
    imageAccount: () => selectAccount('image'),
    agentAccount: () => selectAccount('agent'),
    async textOptions(session) {
      if (!workspace || workspace.session !== session ||
          workspace.ref !== current()?.credentialRef) throw Error('STALE_PROFILE')
      const signal = controller.signal
      const selected = await selectAccount('text')
      activeStorage(session)
      const allowed = await fetchModels(selectedKey('text', selected.accountId), request, signal)
      activeStorage(session)
      if (signal.aborted || selections.get('text')?.accountId !== selected.accountId) throw Error('STALE_PROFILE')
      const ids = new Set(allowed.map(item => item.id))
      const agents = await agentsFor(ids)
      const capable = new Set(agents.map(row => row.modelId))
      const options = routes.filter(row => ids.has(row.modelId) &&
        (row.engines.includes('general') || capable.has(row.modelId)))
        .map(({ modelId, displayName, protocol, engines }) => ({ modelId, displayName, protocol,
          ...(!engines.includes('general') && { agentOnly: true }),
          ...(engines.includes('codex') && !capable.has(modelId) && { coreUnavailable: true }),
        }))
      activeStorage(session)
      if (signal.aborted || selections.get('text')?.accountId !== selected.accountId) throw Error('STALE_PROFILE')
      return { ...selected, models: options.map(row => row.modelId), options, agents,
        preview: options.filter(row => candidates.some(item => item.modelId === row.modelId)).map(row => row.modelId) }
    },
    ...createAgentText(request, (id, imageId, toolConfig) => {
      const modern = selections.get('text')?.accountId === id
      const key = selectedKey(modern ? 'text' : 'agent', id)
      if (imageId && (modern || selectedKey('image', imageId) !== key)) throw Error('STALE_PROFILE')
      if (toolConfig && (!modern || !workspace.toolScope || toolConfig.scope !== workspace.toolScope.signal))
        throw Error('STALE_PROFILE')
      return { key, routes: modern ? routes : classic,
        signal: modern ? AbortSignal.any([controller.signal, workspace.lifetime.signal,
          ...(toolConfig?.projectSignal ? [toolConfig.projectSignal] : []),
          ...(toolConfig && toolConfig.mode !== 'chat' ? [workspace.toolScope.signal] : [])]) : controller.signal }
    }),
    ...createImages(request, recovery.signal, id => selectedKey('image', id)),
    ...createSubmissions(vault, request, recovery.signal, sourceFor, id => selectedKey('h3', id)),
    async protectH3(task) {
      if (!validH3Submission(task)) throw Error('BAD_REQUEST')
      // Probe encryption before the billable request. A probe never issues a usable credential.
      const sealed = vault.sealTask(sourceFor(task), task.apiKey)
      return task.remoteId === null ? null : sealed
    },
    async reauthorizeH3(ids) {
      if (!validH3Ids(ids)) throw Error('BAD_REQUEST')
      const active = current()
      if (!active) throw Error('NO_CREDENTIAL')
      if (!active.persistent) throw Error('CREDENTIAL_UNAVAILABLE')
      const signal = controller.signal
      const key = vault.resolve({ ...scope, credentialRef: active.credentialRef })
      await fetchH3(ids.remoteId, key, request, signal, true)
      if (signal.aborted || current()?.credentialRef !== active.credentialRef) throw Error('STALE_PROFILE')
      return vault.sealTask(sourceFor(ids), key)
    },
    async sealH3(task) {
      if (!task?.apiKey) throw Error('BAD_REQUEST')
      const { apiKey } = authorizeH3(task)
      return vault.sealTask(sourceFor(task), apiKey)
    },
    async resumeH3(task) {
      const key = legacyKey(task)
      if (!task.sealedH3 || task.profileId !== 'workbench') return fetchH3(task.remoteId, key, request, recovery.signal)
      videoResults.delete(task.sealedH3)
      return fetchH3(task.remoteId, key, request, recovery.signal, false, url => {
        if (videoResults.size >= 64) videoResults.delete(videoResults.keys().next().value)
        videoResults.set(task.sealedH3, {url, expires:Date.now() + 120000})
      })
    },
    async downloadH3(task) {
      const key = legacyKey(task)
      const result = videoResults.get(task.sealedH3)
      videoResults.delete(task.sealedH3)
      return fetchH3Content(task.remoteId, key, request, recovery.signal, result?.expires > Date.now() ? result.url : undefined)
    },
    async pollH3(task) {
      const { active, apiKey } = authorizeH3(task)
      const signal = controller.signal
      let key = apiKey
      if (!task.sealedH3) {
        const { credentialRef } = vault.freeze({ ...scope, apiKey, sourceId: sourceFor(task) })
        key = vault.resolve({ ...scope, credentialRef })
      }
      const result = await fetchH3(task.remoteId, key, request, signal)
      if (signal.aborted || current()?.credentialRef !== active.credentialRef) throw Error('STALE_PROFILE')
      return result
    },
    refresh,
    listModels: directory.listModels,
    disconnect() {
      invalidate()
      vault.forget(scope)
      revoke()
    },
    invalidate,
    close() {
      recovery.abort()
      invalidate('navigation')
      vault.close()
    },
  }
}
module.exports = { createConnection }
