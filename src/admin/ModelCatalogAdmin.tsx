import { useEffect, useRef, useState, type FormEvent } from 'react'
import { parseImageModelCatalog, type CatalogScope, type ImageModelCatalog } from '../../shared/imageModelCatalog.mjs'
import { getBananaModelById, getBananaModelCreditLabel } from '../lib/bananaModels'
import { AdminApiError, adminRequest, validateAdminState, type AdminSession, type AdminState } from './modelCatalogAdminApi'
import './modelCatalogAdmin.css'

const scopes: CatalogScope[] = ['gallery', 'agent']
const scopeLabel = { gallery: '画廊', agent: 'Agent' }
type Family = ImageModelCatalog['families'][number]
function reorder<T>(items: T[], index: number, direction: number): T[] {
  const result = [...items]; const target = index + direction
  if (target >= 0 && target < result.length) [result[index], result[target]] = [result[target], result[index]]
  return result
}
function Metadata({ model }: { model: string }) {
  const entry = getBananaModelById(model)
  const priceTier = entry?.supportedSizeTiers?.includes('2K') ? '2K' : entry?.supportedSizeTiers?.[0] ?? '2K'
  const capabilities = [...(entry?.capabilities ?? []), ...(entry?.supportedSizeTiers?.length && !entry.capabilities?.length ? [entry.supportedSizeTiers.join(' / ')] : []), ...(entry?.supportsReferenceImages ? ['支持参考图'] : [])]
  return <div className="mca-metadata"><code>{model}</code><span>{getBananaModelCreditLabel(model, priceTier)} {entry?.supportedSizeTiers && <small>（{priceTier} 基准）</small>}</span><span>{capabilities.join(' · ') || '标准图像生成'}</span></div>
}
function Visibility({ value, prefix, onChange }: { value: Family['visibleIn']; prefix: string; onChange: (scope: CatalogScope, visible: boolean) => void }) {
  return <div className="mca-visibility">{scopes.map(scope => <label key={scope}><input type="checkbox" aria-label={`${prefix} ${scopeLabel[scope]}可见`} checked={value[scope]} onChange={event => onChange(scope, event.target.checked)} />{scopeLabel[scope]}</label>)}</div>
}
function MoveButtons({ label, index, length, onMove }: { label: string; index: number; length: number; onMove: (direction: number) => void }) {
  return <div className="mca-move"><button type="button" aria-label={`${label}上移`} disabled={index === 0} onClick={() => onMove(-1)}>↑</button><button type="button" aria-label={`${label}下移`} disabled={index === length - 1} onClick={() => onMove(1)}>↓</button></div>
}
function Preview({ catalog, scope }: { catalog: ImageModelCatalog; scope: CatalogScope }) {
  const families = catalog.families.filter(family => family.visibleIn[scope] && family.lines.some(line => line.visibleIn[scope]))
  return <div data-catalog-preview className="mca-preview-grid">{families.map(family => <section key={family.id} data-preview-family={family.id} className="mca-preview-family"><h3>{family.label}</h3>{family.lines.filter(line => line.visibleIn[scope]).map(line => <div key={line.model} className="mca-preview-line"><div><strong>{line.label}</strong><span className="mca-tag">{line.shortLabel}</span></div><Metadata model={line.model} /></div>)}</section>)}</div>
}
export default function ModelCatalogAdmin() {
  const [session, setSession] = useState<AdminSession | null>(null)
  const [server, setServer] = useState<AdminState | null>(null)
  const [catalog, setCatalog] = useState<ImageModelCatalog | null>(null)
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const setupToken = useRef<string | null>(null)
  const previewPanel = useRef<HTMLElement | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [conflict, setConflict] = useState(false)
  const [previewedVersion, setPreviewedVersion] = useState<number | null>(null)
  const [previewScope, setPreviewScope] = useState<CatalogScope>('gallery')
  const [rollbackTarget, setRollbackTarget] = useState('')
  const [confirmReload, setConfirmReload] = useState(false)
  const dirty = !!catalog && !!server && JSON.stringify(catalog) !== JSON.stringify(server.draft)
  const valid = !!catalog && !!parseImageModelCatalog(catalog)
  const canPublish = !!server && !dirty && !conflict && valid && previewedVersion === server.draftVersion
  const acceptState = (value: AdminState) => {
    const next = validateAdminState(value)
    setServer(next); setCatalog(structuredClone(next.draft)); setConflict(false); setPreviewedVersion(null); setConfirmReload(false); setRollbackTarget('')
  }
  const failure = (cause: unknown) => {
    setError(cause instanceof Error ? cause.message : '操作失败，请重试。')
    if (cause instanceof AdminApiError && cause.status === 409) setConflict(true)
    if (cause instanceof AdminApiError && cause.status === 401) { setSession({ authenticated: false, configured: true }); setPreviewedVersion(null) }
  }
  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError(''); setNotice('')
    try { await action() } catch (cause) { failure(cause) } finally { setBusy(false) }
  }
  const initialize = () => run(async () => {
    const next = await adminRequest<AdminSession>('session'); setSession(next)
    if (next.authenticated) acceptState(await adminRequest<AdminState>('state'))
  })
  useEffect(() => {
    const fragment = window.location.hash.slice(1)
    if (fragment) {
      const params = new URLSearchParams(fragment)
      setupToken.current = params.get('token') ?? params.get('setup') ?? fragment
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}`)
    }
    void initialize()
    // Initialization deliberately runs only once; credentials never enter browser storage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty) { event.preventDefault(); event.returnValue = '' } }
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  useEffect(() => {
    if (previewedVersion !== null) { previewPanel.current?.focus(); previewPanel.current?.scrollIntoView?.({ block: 'start' }) }
  }, [previewedVersion])
  const authenticate = (event: FormEvent) => {
    event.preventDefault()
    if (!session?.configured && password !== confirmation) { setError('两次密码不一致，请重新输入。'); return }
    void run(async () => {
      if (!session?.configured && !setupToken.current) throw new Error('需要有效的一次性初始化链接，请从本地管理服务获取。')
      const next = await adminRequest<AdminSession>(session?.configured ? 'login' : 'setup', 'POST', session?.configured ? { password } : { token: setupToken.current, password })
      setSession(next); setPassword(''); setConfirmation(''); setupToken.current = null
      acceptState(await adminRequest<AdminState>('state'))
    })
  }
  const edit = (next: ImageModelCatalog) => { setCatalog(next); setPreviewedVersion(null); setNotice(''); setConfirmReload(false) }
  const editFamily = (index: number, update: Partial<Family>) => catalog && edit({ ...catalog, families: catalog.families.map((family, i) => i === index ? { ...family, ...update } : family) })
  const save = () => run(async () => {
    if (!server || !catalog) return
    if (!parseImageModelCatalog(catalog)) throw new Error('请检查名称，并为画廊和 Agent 各保留至少一条可见线路。')
    acceptState(await adminRequest<AdminState>('draft', 'PUT', { catalog, draftVersion: server.draftVersion }, session?.csrfToken)); setNotice('草稿已保存，请预览后发布。')
  })
  const reload = () => {
    if (dirty && !confirmReload) { setConfirmReload(true); return }
    void run(async () => { acceptState(await adminRequest<AdminState>('state')); setNotice('已载入服务器最新版本。') })
  }
  return <main className="mca-root" aria-busy={busy}><div className="mca-shell">
    <header className="mca-header"><div><p className="mca-eyebrow">艾特智绘 · 管理后台</p><h1>生图模型管理</h1><p>统一管理模型名称、展示顺序和可见范围。</p></div>{session?.authenticated && <button disabled={busy} onClick={() => void run(async () => { await adminRequest('logout', 'POST', undefined, session.csrfToken); setSession({ authenticated: false, configured: true }); setServer(null); setCatalog(null); setPreviewedVersion(null) })}>退出登录</button>}</header>
    {error && <div className="mca-message mca-error" role="alert">{error}</div>}
    {notice && <div className="mca-message" role="status">{notice}</div>}
    {busy && session?.authenticated && <p className="mca-processing" role="status">正在处理，请稍候…</p>}
    {!session && <section className="mca-card"><p>{busy ? '正在连接管理服务…' : '尚未连接管理服务。'}</p>{!busy && <button onClick={() => void initialize()}>重试连接</button>}</section>}
    {session && !session.authenticated && <section className="mca-card mca-auth"><h2>{session.configured ? '管理员登录' : '初始化管理员'}</h2><p>{session.configured ? '输入管理员密码以编辑和发布模型目录。' : '使用一次性链接设置管理员密码。'}</p>{!session.configured && !setupToken.current && <p className="mca-help">请先从本地管理服务获取有效的初始化链接。</p>}<form onSubmit={authenticate}><label>管理员密码<input aria-label="管理员密码" type="password" autoComplete={session.configured ? 'current-password' : 'new-password'} required minLength={session.configured ? undefined : 12} maxLength={256} value={password} onChange={event => setPassword(event.target.value)} /></label>{!session.configured && <label>确认密码<input aria-label="确认密码" type="password" autoComplete="new-password" required value={confirmation} onChange={event => setConfirmation(event.target.value)} /></label>}<button className="mca-primary" disabled={busy || (!session.configured && !setupToken.current)}>{busy ? '请稍候…' : session.configured ? '登录' : '设置管理员密码'}</button></form></section>}
    {session?.authenticated && !server && !busy && <section className="mca-card"><button onClick={() => void initialize()}>重试连接</button></section>}
    {session?.authenticated && server && catalog && <>
      <section className="mca-toolbar" aria-label="目录操作"><div><strong>{dirty ? '未保存修改' : '草稿已保存'}</strong><span>草稿 v{server.draftVersion} · 已发布 r{server.publishedRevision}</span></div><div className="mca-actions"><button disabled={busy || !dirty || !valid || conflict} onClick={() => void save()}>保存草稿</button><button disabled={busy || dirty || !valid || conflict} onClick={() => { setPreviewedVersion(server.draftVersion); setPreviewScope('gallery') }}>预览已保存草稿</button><button className="mca-primary" disabled={busy || !canPublish} onClick={() => void run(async () => { acceptState(await adminRequest<AdminState>('publish', 'POST', { draftVersion: server.draftVersion }, session.csrfToken)); setNotice('目录已发布。') })}>发布目录</button></div><p>保存草稿 → 预览 → 发布。每次修改后需要重新预览。</p></section>
      {!valid && <p className="mca-message mca-error" role="alert">名称须为 1–60 字且不含控制字符；画廊和 Agent 各需至少一条可见线路。</p>}
      {(conflict || confirmReload) && <div className="mca-message mca-reload"><p>{confirmReload ? '载入服务器版本将丢弃当前未保存修改。' : '请先核对并保留需要的本地修改，再载入服务器版本。'}</p><button disabled={busy} onClick={reload}>{confirmReload ? '丢弃修改并载入最新版本' : '载入服务器最新版本'}</button>{confirmReload && <button onClick={() => setConfirmReload(false)}>继续编辑</button>}</div>}
      <section aria-labelledby="mca-editor-heading"><div className="mca-section-heading"><div><h2 id="mca-editor-heading">目录编辑</h2><p>{catalog.families.length} 个分组 · {catalog.families.reduce((sum, family) => sum + family.lines.length, 0)} 条线路。关闭分组会同时隐藏该范围内的全部线路。</p></div></div><fieldset disabled={busy} className="mca-editor-fieldset">{catalog.families.map((family, familyIndex) => <section key={family.id} className="mca-card mca-family" data-family-id={family.id}>
        <div className="mca-family-header"><span className="mca-number">{String(familyIndex + 1).padStart(2, '0')}</span><label className="mca-family-name">分组名称<input aria-label={`分组名称 ${family.id}`} maxLength={60} value={family.label} onChange={event => editFamily(familyIndex, { label: event.target.value })} /><small>{family.id}</small></label><Visibility prefix={`分组 ${family.id}`} value={family.visibleIn} onChange={(scope, visible) => editFamily(familyIndex, { visibleIn: { ...family.visibleIn, [scope]: visible } })} /><MoveButtons label={`分组 ${family.id} `} index={familyIndex} length={catalog.families.length} onMove={direction => edit({ ...catalog, families: reorder(catalog.families, familyIndex, direction) })} /></div>
        <div className="mca-lines">{family.lines.map((line, lineIndex) => {
          const updateLine = (value: Partial<Family['lines'][number]>) => editFamily(familyIndex, { lines: family.lines.map((item, i) => i === lineIndex ? { ...item, ...value } : item) })
          return <div key={line.model} className="mca-line" data-line-model={line.model}><div className="mca-line-fields"><label>线路名称<input aria-label={`线路名称 ${line.model}`} value={line.label} maxLength={60} onChange={event => updateLine({ label: event.target.value })} /></label><label>简短名称<input aria-label={`线路简称 ${line.model}`} value={line.shortLabel} maxLength={60} onChange={event => updateLine({ shortLabel: event.target.value })} /></label><Visibility prefix={`线路 ${line.model}`} value={line.visibleIn} onChange={(scope, visible) => updateLine({ visibleIn: { ...line.visibleIn, [scope]: visible } })} /><MoveButtons label={`线路 ${line.model} `} index={lineIndex} length={family.lines.length} onMove={direction => editFamily(familyIndex, { lines: reorder(family.lines, lineIndex, direction) })} /></div><Metadata model={line.model} /></div>
        })}</div>
      </section>)}</fieldset></section>
      {previewedVersion === server.draftVersion && !dirty && <section ref={previewPanel} tabIndex={-1} className="mca-card mca-preview-panel" aria-labelledby="mca-preview-heading"><div className="mca-section-heading"><div><h2 id="mca-preview-heading">发布预览</h2><p>已保存草稿 v{server.draftVersion} · 仅展示目录，不会生成图片。</p></div><div className="mca-actions">{scopes.map(scope => <button key={scope} aria-pressed={previewScope === scope} onClick={() => setPreviewScope(scope)}>{scopeLabel[scope]} 预览</button>)}</div></div><Preview catalog={server.draft} scope={previewScope} /></section>}
      <section className="mca-card" aria-labelledby="mca-history-heading"><h2 id="mca-history-heading">发布历史</h2><p>将选定版本重新发布为新版本。历史版本会保留；回滚也会替换当前草稿。</p><div className="mca-history"><label>选择回滚版本<select aria-label="选择回滚版本" value={rollbackTarget} disabled={busy} onChange={event => setRollbackTarget(event.target.value)}><option value="">请选择历史版本</option>{server.history.filter(item => item.revision !== server.publishedRevision).map(item => <option key={item.revision} value={item.revision}>r{item.revision} · {new Date(item.at).toLocaleString('zh-CN')}</option>)}</select></label><button disabled={busy || !rollbackTarget || dirty || conflict} onClick={() => void run(async () => { const revision = Number(rollbackTarget); acceptState(await adminRequest<AdminState>('rollback', 'POST', { revision, expectedPublishedRevision: server.publishedRevision }, session.csrfToken)); setNotice(`已将 r${revision} 回滚发布为新版本。`) })}>{rollbackTarget ? `将 r${rollbackTarget} 回滚发布为新版本` : '回滚发布为新版本'}</button></div>{dirty && <p className="mca-help">请先保存当前修改后再回滚。</p>}<ul className="mca-history-list">{server.history.map(item => <li key={item.revision}><strong>r{item.revision}{item.revision === server.publishedRevision ? ' · 当前版本' : ''}</strong><time dateTime={item.at}>{new Date(item.at).toLocaleString('zh-CN')}</time></li>)}</ul></section>
      <p className="mca-footer">模型 ID、价格和能力来自当前模型注册表。此处只修改展示目录。</p>
    </>}
  </div></main>
}
