const { contextBridge, ipcRenderer } = require('electron')

if (typeof process !== 'undefined' && process.isMainFrame &&
    process.argv.includes(`--aittco-workbench=${location.protocol}//${location.host}`)) {
  contextBridge.exposeInMainWorld('desktopWorkbenchEnabled', true)
  if (location.href === 'app://local/index.html') {
    if (process.argv.includes('--aittco-agent-preview')) contextBridge.exposeInMainWorld('desktopWorkbenchPreview', true)
    // Read local bytes only in the isolated world. Verification repeats this read
    // after the main process has acquired the deletion revision for the task.
    async function readLocal(storage, id, preview, origin, includeBytes=false) {
      if (!['images', 'media'].includes(storage) || typeof id !== 'string' || !/^[\w-]{1,256}$/.test(id)) return null
      const image = storage === 'images'
      const ownerKey = 'aap:studio-local-owner:' + (image ? 'image:' : 'media:') + id
      const allowed = () => location.href === 'app://local/index.html' && localStorage.getItem(ownerKey) === null
      if (!allowed()) return null
      const db = await new Promise((resolve, reject) => {
        const open = indexedDB.open('gpt-image-playground')
        open.onupgradeneeded = () => open.transaction.abort()
        open.onerror = () => reject(open.error)
        open.onsuccess = () => resolve(open.result)
      })
      let row, asset
      try {
        const tx = db.transaction([storage, 'videoAssets'])
        const original = tx.objectStore(storage).get(id)
        const index = tx.objectStore('videoAssets').get(image ? 'image:' + id : id)
        await new Promise((resolve, reject) => {
          tx.oncomplete = resolve
          tx.onabort = () => reject(tx.error)
        })
        row = original.result
        asset = index.result
      } finally { db.close() }
      if (!allowed() || row?.id !== id || row.removedAt != null || asset?.removedAt != null ||
          (asset && (asset.type !== (image ? 'image' : 'video') || (asset.storage ?? 'media') !== storage ||
            (asset.storageId ?? asset.id) !== id))) return null
      // A shared content hash may be present in several projects.
      const scope = origin ?? await ipcRenderer.invoke('workbench:activeMediaScope')
      if (row.workbench && (!scope || scope.owner !== row.workbench.owner || scope.project !== row.workbench.project)) return null
      if (image) {
        const prefix = 'atstudio.image.history.v1:'
        const own = scope && prefix + JSON.stringify([scope.owner, scope.project])
        let restricted = Boolean(row.workbenchOnly)
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i)
          if (!key?.startsWith(prefix)) continue
          if (!JSON.parse(localStorage.getItem(key)).some(run => run.refs.includes(id) || run.outputs.includes(id))) continue
          restricted = key !== own
          if (!restricted) break
        }
        if (restricted) return null
      }
      let blob
      if (image) {
        const match = /^data:(image\/(?:png|jpeg|webp|gif|avif));base64,/i.exec(row.dataUrl)
        if (!match || row.source === 'mask') return null
        const raw = atob(row.dataUrl.slice(match[0].length))
        const bytes = new Uint8Array(raw.length)
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
        blob = new Blob([bytes], { type: match[1] })
      } else {
        blob = row.blob
        if (!(blob instanceof Blob) || !/^video\/(webm|mp4|quicktime|ogg)$/.test(row.mime) ||
            blob.type !== row.mime || blob.size !== row.size) return null
      }
      if (!blob.size || blob.size > 128 * 1024 * 1024) return null
      const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
      const digest = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
      const source = document.createElement(image ? 'img' : 'video')
      const url = URL.createObjectURL(blob)
      let timer
      try {
        await new Promise((resolve, reject) => {
          timer = setTimeout(reject, 12000)
          if (image) source.onload = resolve
          else source.onloadeddata = resolve
          source.onerror = reject
          source.src = url
        })
        const width = image ? source.naturalWidth : source.videoWidth
        const height = image ? source.naturalHeight : source.videoHeight
        const durationMs = image ? null : Math.round(source.duration * 1000)
        if (!allowed() || !width || !height || (!image && !(durationMs > 0 && Number.isSafeInteger(durationMs)))) return null
        const result = { width, height, durationMs, digest, mime: blob.type }
        if (includeBytes) result.bytes = await blob.arrayBuffer()
        if (preview) {
          const canvas = document.createElement('canvas')
          const scale = Math.min(1, 240 / Math.max(width, height))
          canvas.width = Math.max(1, Math.round(width * scale))
          canvas.height = Math.max(1, Math.round(height * scale))
          canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height)
          result.preview = canvas.toDataURL('image/png')
        }
        return result
      } finally {
        clearTimeout(timer)
        source.removeAttribute('src')
        if (!image) source.load()
        URL.revokeObjectURL(url)
      }
    }
    ipcRenderer.on('workbench:verifyLocal', async (event, { storage, id, origin, includeBytes }) => {
      const [port] = event.ports
      try { port.postMessage(await readLocal(storage, id, false, origin,includeBytes).catch(() => null)) }
      finally { port.close() }
    })
    contextBridge.exposeInMainWorld('workbench', Object.freeze({
      submitH3: task => ipcRenderer.invoke('workbench:submitH3', task),
      cancelH3: id => ipcRenderer.invoke('workbench:cancelH3', id),
      imageAccount: () => ipcRenderer.invoke('workbench:imageAccount'),
      agentAccount: () => ipcRenderer.invoke('workbench:agentAccount'),
      taskProgress: (session, task) => ipcRenderer.invoke('workbench:taskProgress', session, task),
      taskTimeline: (session, task) => ipcRenderer.invoke('workbench:taskTimeline', session, task),
      submitTask: async (job, onDelta, onProgress) => {
        const delta = (_event, id, text) => {
          if (id === job.localId && typeof text === 'string') onDelta(text)
        }
        const progress = (_event, id, state) => {
          if (id === job.localId) onProgress(state)
        }
        if (typeof onDelta === 'function') ipcRenderer.on('workbench:taskDelta', delta)
        if (typeof onProgress === 'function') ipcRenderer.on('workbench:taskState', progress)
        try {
          return await ipcRenderer.invoke('workbench:submitTask', job)
        } finally {
          ipcRenderer.removeListener('workbench:taskDelta', delta)
          ipcRenderer.removeListener('workbench:taskState', progress)
        }
      },
      submitAgentText: async (job, onDelta) => {
        const handler = (_event, id, text) => {
          if (id === job.localId && typeof text === 'string') onDelta(text)
        }
        if (typeof onDelta === 'function') ipcRenderer.on('workbench:agentDelta', handler)
        try {
          return await ipcRenderer.invoke('workbench:submitAgentText', job)
        } finally {
          ipcRenderer.removeListener('workbench:agentDelta', handler)
        }
      },
      cancelAgentText: id => ipcRenderer.invoke('workbench:cancelAgentText', id),
      submitImage: job => ipcRenderer.invoke('workbench:submitImage', job),
      nextImage: id => ipcRenderer.invoke('workbench:nextImage', id),
      cancelImage: id => ipcRenderer.invoke('workbench:cancelImage', id),
      h3Account: () => ipcRenderer.invoke('workbench:h3Account'),
      h3Receipt: ids => ipcRenderer.invoke('workbench:h3Receipt', ids),
      protectH3: task => ipcRenderer.invoke('workbench:protectH3', task),
      reauthorizeH3: ids => ipcRenderer.invoke('workbench:reauthorizeH3', ids),
      sealH3: task => ipcRenderer.invoke('workbench:sealH3', task),
      resumeH3: task => ipcRenderer.invoke('workbench:resumeH3', task),
      downloadH3: task => ipcRenderer.invoke('workbench:downloadH3', task),
      pollH3: task => ipcRenderer.invoke('workbench:pollH3', task),
      connectionStatus: () => ipcRenderer.invoke('workbench:connectionStatus'),
      connect: key => ipcRenderer.invoke('workbench:connect', key),
      importProfile: key => ipcRenderer.invoke('workbench:importProfile', key),
      cancelConnect: () => ipcRenderer.invoke('workbench:cancelConnect'),
      creationDraft: (session, task, project, kind, value) => ipcRenderer.invoke('workbench:creationDraft', session, task, project, kind, value),
      officeDocument: (session, task, project, action) => ipcRenderer.invoke('workbench:officeDocument', session, task, project, action),
      projectSkill: (session, task, project, action) => ipcRenderer.invoke('workbench:projectSkill', session, task, project, action),
      projectDocuments: (session, task, project, action) => ipcRenderer.invoke('workbench:projectDocuments', session, task, project, action),
      openWorkspace: () => ipcRenderer.invoke('workbench:openWorkspace'),
      saveWorkspace: (session, data) => ipcRenderer.invoke('workbench:saveWorkspace', session, data),
      saveDraft: (session, id, draft) => ipcRenderer.invoke('workbench:saveDraft', session, id, draft),
      saveReply: (session, id, patch) => ipcRenderer.invoke('workbench:saveReply', session, id, patch),
      textOptions: session => ipcRenderer.invoke('workbench:textOptions', session),
      disconnect: () => ipcRenderer.invoke('workbench:disconnect'),
      refreshModels: () => ipcRenderer.invoke('workbench:refreshModels'),
      queryBalance: () => ipcRenderer.invoke('workbench:queryBalance'),
      listModels: request => ipcRenderer.invoke('workbench:listModels', request),
      start: request => ipcRenderer.invoke('workbench:start', request),
      startExample: (id, scenario) => ipcRenderer.invoke('workbench:startExample', id, scenario),
      resumeExample: id => ipcRenderer.invoke('workbench:resumeExample', id),
      stop: id => ipcRenderer.invoke('workbench:stop', id),
      replay: (id, after) => ipcRenderer.invoke('workbench:replay', id, after),
      decide: answer => ipcRenderer.invoke('workbench:decide', answer),
      previewLocalAsset: (storage, id) => readLocal(storage, id, true).catch(() => null),
      removeProjectAsset: (session, task, project, id) => {
        if (!navigator.userActivation.isActive) throw Error('Confirm removal first')
        return ipcRenderer.invoke('workbench:removeProjectAsset', session, task, project, id)
      },
      bindProjectAsset: (session, task, project, storage, id, digest) => {
        const channel = navigator.userActivation.isActive ? 'workbench:bindProjectAsset' : 'workbench:bindGeneratedAsset'
        return ipcRenderer.invoke(channel, session, task, project, storage, id, digest)
      },
      listProjectAssets: (session, task, page) => ipcRenderer.invoke('workbench:listProjectAssets', session, task, page),
      chooseProject: (session, task) => ipcRenderer.invoke('workbench:chooseProject', session, task),
      openFolderProject: (session, task) => ipcRenderer.invoke('workbench:openFolderProject', session, task),
      restoreProject: (session, task) => ipcRenderer.invoke('workbench:restoreProject', session, task),
      setProjectReading: (session, task, action) => ipcRenderer.invoke('workbench:setProjectReading', session, task, action),
      codeView: (session, task, action) => ipcRenderer.invoke('workbench:codeView', session, task, action),
      projectService: (session, task, request) => ipcRenderer.invoke('workbench:projectService', session, task, request),
      codePolicy: async (session, task, request) => {
        if (!request?.revoke && !navigator.userActivation.isActive) throw Error('Confirm policy first')
        return ipcRenderer.invoke('workbench:codePolicy', session, task, request)
      },
      codeDecision: async (session, task, reply) => {
        if (reply?.decision === 'accept' && !navigator.userActivation.isActive) throw Error('Confirm action first')
        return ipcRenderer.invoke('workbench:codeDecision', session, task, reply)
      },
      desktopAvailable: process.platform==='win32' && process.arch==='x64',
      desktopAction: async(session,task,request,onProgress)=>{
        if(request?.kind==='start'&&!navigator.userActivation.isActive)throw Error('Confirm action first')
        const listener=(_,owner,target,state)=>{if(session===owner&&task===target)onProgress(state)}
        if(typeof onProgress==='function')ipcRenderer.on('workbench:desktopProgress',listener)
        try{return await ipcRenderer.invoke('workbench:desktopAction',session,task,request)}
        finally{ipcRenderer.removeListener('workbench:desktopProgress',listener)}
      },
      runLocalCode: async (session, task, request, onProgress) => {
        if (!navigator.userActivation.isActive || typeof onProgress !== 'function') throw Error('Confirm action first')
        const progress = (_event, id, state) => {
          if (id === request.localId) onProgress(state)
        }
        ipcRenderer.on('workbench:localCodeState', progress)
        try {
          return await ipcRenderer.invoke('workbench:runLocalCode', session, task, request)
        } finally {
          ipcRenderer.removeListener('workbench:localCodeState', progress)
        }
      },
      stopLocalCode: (session, task, request) => ipcRenderer.invoke('workbench:stopLocalCode', session, task, request),
      undoCode: (session, task, request) => ipcRenderer.invoke('workbench:undoCode', session, task, request),
      previewProject: (session, task) => ipcRenderer.invoke('workbench:previewProject', session, task),
      releaseProject: (session, task) => ipcRenderer.invoke('workbench:releaseProject', session, task),
      leaveWorkspace: session => ipcRenderer.invoke('workbench:leaveWorkspace', session),
      onEvent: listener => {
        if (typeof listener !== 'function') throw new TypeError('Expected listener')
        const handler = (_event, data) => listener(data)
        ipcRenderer.on('workbench:event', handler)
        return () => ipcRenderer.removeListener('workbench:event', handler)
      },
    }))
  }
}

if (typeof process !== 'undefined' && process.isMainFrame && location.href === 'app://local/index.html') {
  contextBridge.exposeInMainWorld('desktopMediaDeletion', {
    begin: (storage, id) => ipcRenderer.invoke('desktop-media:beginDelete', storage, id),
    finish: token => ipcRenderer.invoke('desktop-media:finishDelete', token),
  })
  contextBridge.exposeInMainWorld('desktopMayDeleteMedia', (storage, id) =>
    ipcRenderer.invoke('desktop-media:mayDelete', storage, id))
}

contextBridge.exposeInMainWorld('desktopUpdater', Object.freeze({
  getState: () => ipcRenderer.invoke('desktop-update:state'),
  check: () => ipcRenderer.invoke('desktop-update:check'),
  download: () => ipcRenderer.invoke('desktop-update:download'),
  install: () => ipcRenderer.invoke('desktop-update:install'),
  setBusy: busy => ipcRenderer.invoke('desktop-update:busy', busy === true),
  onState: listener => {
    if (typeof listener !== 'function') return () => {}
    const handler = (_event, state) => listener(state)
    ipcRenderer.on('desktop-update:changed', handler)
    return () => ipcRenderer.removeListener('desktop-update:changed', handler)
  },
}))
