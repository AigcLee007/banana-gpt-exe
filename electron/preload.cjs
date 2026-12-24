const { contextBridge, ipcRenderer } = require('electron')

if (typeof process !== 'undefined' && process.isMainFrame &&
    process.argv.includes(`--aittco-workbench=${location.protocol}//${location.host}`)) {
  contextBridge.exposeInMainWorld('desktopWorkbenchEnabled', true)
  if (location.href === 'app://local/index.html') {
    contextBridge.exposeInMainWorld('workbench', Object.freeze({
      submitH3: task => ipcRenderer.invoke('workbench:submitH3', task),
      cancelH3: id => ipcRenderer.invoke('workbench:cancelH3', id),
      imageAccount: () => ipcRenderer.invoke('workbench:imageAccount'),
      agentAccount: () => ipcRenderer.invoke('workbench:agentAccount'),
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
      listProjectAssets: (session, task, page) => ipcRenderer.invoke('workbench:listProjectAssets', session, task, page),
      chooseProject: (session, task) => ipcRenderer.invoke('workbench:chooseProject', session, task),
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
