const { app, BrowserWindow, shell, protocol, net, ipcMain, dialog } = require('electron')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { EventEmitter } = require('node:events')
const { handleUguuUpload } = require('./uguu-upload.cjs')
const { createVisionaryElectronFetch, handleVisionaryResult } = require('./visionary-result.cjs')
const { handleDesktopApiProxy, handleMidjourneyProxy, handleImageDownload } = require('./midjourney-proxy.cjs')
const { createUpdateController, getUpdateFeed, isTrustedUpdateSender } = require('./desktop-updater.cjs')

const { desktopMode, previewMetadata } = require('./workbench/desktopMode.cjs')
const { isDev, workbench, preview, allowUpdates } = desktopMode(app.isPackaged, require('../package.json'), process.env)
let mainWindow = null
let desktopUpdates = null
const localWorkbench = !isDev && workbench
if (preview && !app.commandLine.hasSwitch('user-data-dir')) {
  const directory = path.join(app.getPath('appData'), previewMetadata.name)
  require('node:fs').mkdirSync(directory, { recursive: true })
  app.setPath('userData', directory)
  app.setPath('sessionData', directory)
}
// Only one application may reconcile unfinished runs for a given userData path.
if (localWorkbench && !app.requestSingleInstanceLock()) app.quit()
if (localWorkbench) {
  app.on('second-instance', () => {
    if (mainWindow?.isMinimized()) mainWindow.restore()
    mainWindow?.focus()
  })
}
let runtime = null
let journal = null
let connection = null

// Windows safeStorage can already round-trip in memory while Chromium's
// first Local State write is still pending. Never report a durable login then.
async function waitForProfileStorage(signal) {
  if (process.platform !== 'win32' || !require('electron').safeStorage.isEncryptionAvailable()) return
  const file = path.join(app.getPath('userData'), 'Local State')
  const { readFile } = require('node:fs/promises')
  const { setTimeout: delay } = require('node:timers/promises')
  for (let attempt = 0; attempt < 120 && !signal.aborted; attempt++) {
    try {
      if (JSON.parse(await readFile(file, 'utf8'))?.os_crypt?.encrypted_key) return
    } catch (error) {
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) break
    }
    await delay(100)
  }
  throw Error(signal.aborted ? 'STALE_PROFILE' : 'CREDENTIAL_UNAVAILABLE')
}

function getConnection() {
  if (desktopUpdates?.getState().status === 'installing') throw new Error('Update in progress')
  if (connection) return connection
  const { openVault } = require('./workbench/credentials.cjs')
  const { createConnection } = require('./workbench/connection.cjs')
  const binary = require('./workbench/coreBinary.cjs')
  const directory = () => binary.coreDirectory(app.isPackaged ? process.resourcesPath : undefined)
  const available = binary.createAvailability()
  const vault = openVault({
    filename: path.join(app.getPath('userData'), 'workbench', 'credentials.sqlite'),
    safeStorage: require('electron').safeStorage,
  })
  connection = createConnection({ vault, waitForProfileStorage,
    preview,
    core: {
      available: async () => available(directory()),
      resolve: async () => binary.resolveCore(directory()),
      run: require('./workbench/codex.cjs').runCodex,
    },
    projectAssets: page => getRuntime().assets().page(page),
    bindAsset: (id, verify, origin) => getRuntime().assets(origin).bindLocal(id, verify),
    removeAsset: id => getRuntime().assets().removeLocal(id), revoke() {
    runtime?.closeExamples()
    stopLocalCheck()
  }, folder: {
    userData: app.getPath('userData'),
    async confirmCharge({ index, model, http, digest }) {
      if (!mainWindow || mainWindow.isDestroyed()) throw Error('STALE_PROFILE')
      const { response } = await dialog.showMessageBox(mainWindow, {
        type: 'warning', title: '核对上次请求费用', buttons: ['暂不继续', '已核对，发起新请求'], defaultId: 0, cancelId: 0,
        message: '第 ' + index + ' 次请求没有完整用量回执，可能已经扣费。',
        detail: (http ? 'HTTP ' + http : '未收到响应头') + (digest ? ' · 编号摘要 ' + digest : '') +
          '\n请先核对本站账单。继续将使用 ' + model + ' 发起新的计费请求，无法撤销上次扣款。'
      })
      return response === 1
    },
    async confirmSite({label,files}) {
      if (!mainWindow || mainWindow.isDestroyed()) throw Error('STALE_PROFILE')
      const {response}=await dialog.showMessageBox(mainWindow,{
        type:'question',title:'导出静态官网',buttons:['取消','确认新建四个文件'],defaultId:0,cancelId:0,
        message:`在「${label}」根目录新建首页和素材？`,
        detail:files.join('\n')+'\n\n遇到同名文件将整组停止，不会覆盖。导出不计费，不会发布到网络。导出的副本不纳入代码撤销。'
      })
      return response===1
    },
    async confirmPolicy({ label, model, policy, root }) {
      if (!mainWindow || mainWindow.isDestroyed()) throw Error('STALE_PROFILE')
      if (policy === 'host') {
        const { response } = await dialog.showMessageBox(mainWindow, {
          type: 'warning', title: '本机终端授权', buttons: ['取消', '信任项目并启用本机终端'], defaultId: 0, cancelId: 0,
          message: '允许 ' + model + ' 在真实项目中执行命令？',
          detail: root + '\n\n当前任务内免逐次确认写入、安装依赖、运行 npm、pnpm、Yarn、Node、Git、PowerShell 和任意 CMD 命令、启动服务。' +
            '命令、脚本和依赖会以你的 Windows 身份执行，能联网并访问项目外文件。输出会发给模型，命令造成的变更不能用工作台直接撤销。' +
            '仅对可信项目启用。切换授权或任务将停止托管服务。',
        })
        return response === 1
      }
      const full = policy === 'full'
      const title = full ? '完全访问权限' : '帮我批准'
      const { response } = await dialog.showMessageBox(mainWindow, {
        type: full ? 'warning' : 'question', title, buttons: ['取消', '启用' + title], defaultId: 0, cancelId: 0,
        message: '允许 ' + model + ' 在当前任务中使用「' + label + '」的' + title + '？',
        detail: (full ? '智能体可直接修改项目文件并执行支持的隔离 Node 命令，不再逐次询问。'
          : '自动批准新建小型文本资料、隔离测试和语法检查。其他写入和运行脚本仍会询问。') +
          '操作结果可发给模型。仅限当前任务和模型，切换项目或重启后失效。不会授权全盘访问、任意命令或电脑控制。',
      })
      return response === 1
    },
    async confirmUndo({ label, files, conflicts }) {
      if (!mainWindow || mainWindow.isDestroyed()) throw Error('STALE_PROFILE')
      const { response } = await dialog.showMessageBox(mainWindow, {
        type: 'warning', title: '撤销工作台变更', buttons: ['取消', '确认撤销'], defaultId: 0, cancelId: 0,
        message: `撤销「${label}」中 ${files.length} 个文件的改动？`,
        detail: [...files.map(file => `${file.created ? '删除新建文件' : '恢复修改前的内容'}　${file.path}`),
          ...(conflicts ? [`另有 ${conflicts} 个文件已变化，将保留当前内容。`] : []),
          '', '将逐个核对文件，跳过之后改动过的文件。Git 暂存区保持不变。确认有效期为 60 秒。'].join('\n'),
      })
      return response === 1
    },
    dialog: { showOpenDialog(options) {
      if (!mainWindow || mainWindow.isDestroyed()) throw Error('STALE_PROFILE')
      return dialog.showOpenDialog(mainWindow, { ...options, title: '打开项目文件夹 · 项目对话可按需读取文件并发给模型', buttonLabel: '打开项目' })
    } },
  } })
  return connection
}

function getRuntime() {
  if (desktopUpdates?.getState().status === 'installing') throw new Error('Update in progress')
  if (runtime) return runtime
  // SQLite is optional for the legacy application. Never run without durable storage.
  const { openJournal } = require('./workbench/journal.cjs')
  const { createRuntime } = require('./workbench/runtime.cjs')
  const db = openJournal(path.join(app.getPath('userData'), 'workbench', 'runtime.sqlite'))
  try {
    db.interrupt()
    runtime = createRuntime(db, event => {
      const contents = mainWindow?.webContents
      if (contents && !contents.isDestroyed() && contents.mainFrame.url === 'app://local/index.html') {
        // The renderer saves the example's task → run ID before starting it.
        // Commit pending DOM storage at both boundaries before displaying a pause.
        if ((event.kind === 'run.started' && event.payload.scenario) || event.kind === 'run.paused') {
          contents.session.flushStorageData()
        }
        contents.mainFrame.send('workbench:event', event)
      }
    }, () => getConnection().principal(), () => getConnection().exampleTask())
    journal = db
    return runtime
  } catch (error) {
    db.close()
    throw error
  }
}

function stopLocalCheck() {
  try { runtime?.cancelActive() } catch {
    runtime?.closeExamples()
    // An interrupted run is reconciled on the next successful database open.
    journal?.close()
    journal = null
    runtime = null
  }
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      allowServiceWorkers: true,
    },
  },
])

function createWindow() {
  const entry = isDev ? process.env.VITE_DEV_SERVER_URL : 'app://local/index.html'
  const { protocol, host } = new URL(entry)
  const workbenchOrigin = workbench ? `${protocol}//${host}` : ''
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 1024,
    minHeight: 700,
    title: preview ? previewMetadata.productName : '艾特智绘',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      additionalArguments: [`--aittco-workbench=${workbenchOrigin}`, ...(preview ? ['--aittco-agent-preview'] : [])],
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  })
  mainWindow = win
  win.webContents.on('did-start-navigation', details => {
    if (!details.isMainFrame) return
    desktopUpdates?.setBusy(true)
    connection?.invalidate('navigation')
    stopLocalCheck()
  })
  win.webContents.on('render-process-gone', () => {
    connection?.invalidate('navigation')
    stopLocalCheck()
  })
  win.on('close', event => {
    if (!runtime?.active()) return
    const action = dialog.showMessageBoxSync(win, {
      type: 'question', message: '本地自检仍在运行',
      buttons: ['最小化并继续', '停止自检并关闭', '取消'],
      defaultId: 0, cancelId: 2,
    })
    if (action === 1) return stopLocalCheck()
    event.preventDefault()
    if (action === 0) win.minimize()
  })
  win.on('closed', () => {
    runtime?.closeExamples()
    stopLocalCheck()
    connection?.close()
    connection = null
    mainWindow = null
    desktopUpdates?.setBusy(true)
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  win.loadURL(entry)
}

app.whenReady().then(() => {
  if (localWorkbench) {
    const { register, registerConnection } = require('./workbench/ipc.cjs')
    register(ipcMain, () => mainWindow?.webContents, getRuntime)
    registerConnection(ipcMain, () => mainWindow?.webContents, getConnection)
  }
  ipcMain.handle('desktop-media:mayDelete', (event, storage, id) => {
    if (!isTrustedUpdateSender(event, mainWindow?.webContents)) throw Error('Untrusted media request')
    try {
      return require('./workbench/media/retention.cjs').mayDelete(
        path.join(app.getPath('userData'), 'workbench', 'runtime.sqlite'), storage, id)
    } catch { throw Error('Media index unavailable') }
  })
  ipcMain.handle('desktop-media:beginDelete', (event, storage, id) => {
    if (!isTrustedUpdateSender(event, mainWindow?.webContents)) throw Error('Untrusted media request')
    try {
      return require('./workbench/media/retention.cjs').beginDelete(
        path.join(app.getPath('userData'), 'workbench', 'runtime.sqlite'), storage, id, event.sender.id)
    } catch { throw Error('Media index unavailable') }
  })
  ipcMain.handle('desktop-media:finishDelete', (event, token) => {
    if (!isTrustedUpdateSender(event, mainWindow?.webContents)) throw Error('Untrusted media request')
    return require('./workbench/media/retention.cjs').finishDelete(token, event.sender.id)
  })
  const feed = getUpdateFeed(process.platform, process.arch)
  const updateEnabled = allowUpdates && Boolean(feed)
  // Only packaged Windows x64 clients get a network-capable updater.
  // Mac clients use the renderer's existing version.json manual-download flow.
  const updater = updateEnabled
    ? new (require('electron-updater').NsisUpdater)({ provider: 'generic', url: feed, channel: 'latest' })
    : new EventEmitter()
  desktopUpdates = createUpdateController({
    updater, currentVersion: app.getVersion(), enabled: updateEnabled,
    recovery: updateEnabled ? require('./update-recovery.cjs').createRecovery(
      app.getPath('userData'), path.dirname(process.execPath), app.getPath('temp')) : null,
    hasLocalRun: () => Boolean(runtime?.active() || connection?.hasActiveTasks()),
  })
  desktopUpdates.subscribe(state => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      // Squirrel on macOS may validate/extract asynchronously after the user accepts.
      // Block new interactive work until installation quits or reports an error.
      mainWindow.setEnabled(state.status !== 'installing')
      mainWindow.webContents.send('desktop-update:changed', state)
    }
  })
  for (const [channel, action] of Object.entries({
    state: () => desktopUpdates.getState(), check: () => desktopUpdates.check(),
    download: () => desktopUpdates.download(), install: () => desktopUpdates.install(),
    busy: value => { desktopUpdates.setBusy(value); return undefined },
  })) {
    ipcMain.handle(`desktop-update:${channel}`, (event, value) => {
      if (!isTrustedUpdateSender(event, mainWindow?.webContents)) throw new Error('Untrusted update request')
      return action(value)
    })
  }
  desktopUpdates.start()
  if (!isDev) {
    const distDir = path.join(__dirname, '..', 'dist')
    const fetchVisionaryResult = createVisionaryElectronFetch(net)

    protocol.handle('app', (request) => {
      const url = new URL(request.url)
      if (url.hostname !== 'local') return new Response('Not found', { status: 404 })
      if (url.pathname === '/media-upload/uguu') return handleUguuUpload(request, (...args) => net.fetch(...args))
      if (url.pathname === '/desktop-api-proxy') return handleDesktopApiProxy(request, (...args) => net.fetch(...args))
      if (url.pathname.startsWith('/api-proxy/')) return handleMidjourneyProxy(request, (...args) => net.fetch(...args), process.env.API_PROXY_URL || 'https://vip.aittco.com')
      if (url.pathname === '/download-proxy') return handleImageDownload(request, (...args) => net.fetch(...args))
      if (url.pathname.startsWith('/image-result/')) return handleVisionaryResult(request, fetchVisionaryResult)
      let pathname = decodeURIComponent(url.pathname)

      if (pathname === '/' || pathname === '') {
        pathname = '/index.html'
      }

      const filePath = path.normalize(path.join(distDir, pathname))

      if (!filePath.startsWith(distDir)) {
        return new Response('Not found', { status: 404 })
      }

      return net.fetch(pathToFileURL(filePath).toString())
    })
  }

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('will-quit', () => {
  runtime?.closeExamples()
  desktopUpdates?.dispose()
  stopLocalCheck()
  journal?.close()
})
