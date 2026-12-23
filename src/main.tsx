import 'core-js/actual/array/at'
import 'katex/dist/katex.min.css'
import 'streamdown/styles.css'
import './index.css'
import { installMobileViewportGuards } from './lib/viewport'
import { loadImageLineCatalog } from './lib/imageLineCatalog'
import { loadImageModelCatalog } from './lib/imageModelCatalog'

installMobileViewportGuards()

async function bootstrap() {
  if (window.location.pathname === '/model-admin' || window.location.pathname.startsWith('/model-admin/')) {
    await loadImageLineCatalog(window.location)
    await import('./admin/startAdmin')
    return
  }
  let storage: Storage | undefined
  try { storage = window.localStorage } catch { /* Storage is optional. */ }
  if (window.workbench && !window.__AAP__?.baseUrl) {
    const { preflightCredentials } = await import('./workbench/runtime/migrateCredentials')
    preflightCredentials(storage)
  }
  await Promise.all([loadImageLineCatalog(window.location, storage), loadImageModelCatalog(window.location, storage)])
  await import('./startApp')
}

void bootstrap()
