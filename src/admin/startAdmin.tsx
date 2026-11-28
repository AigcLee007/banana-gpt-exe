import { createRoot } from 'react-dom/client'
import ModelCatalogAdmin from './ModelCatalogAdmin'

document.title = '生图模型管理 · 艾特智绘'
createRoot(document.getElementById('root')!).render(<ModelCatalogAdmin />)
