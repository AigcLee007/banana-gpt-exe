import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import { LegacyAudit } from './LegacyAudit'
import { canReuseProfile, reuseProfile } from './runtime/migrateCredentials'
import type { AccountBalance, ConnectionResult, StoredConnection, WorkbenchBridge } from './runtime/contracts'
import './connection.css'

const errors = {
  CONNECTION_CANCELLED: '已取消连接，未保存本次密钥。请重新输入或选择配置后重试。',
  PROFILE_UNAVAILABLE: '当前配置已变化，请检查站点设置。',
  UNAUTHORIZED: '密钥无效或已撤销，请检查后重试。',
  FORBIDDEN: '此密钥没有查询模型的权限。',
  INSUFFICIENT_BALANCE: '余额不足，请检查站点账户。',
  RATE_LIMITED: '请求过于频繁，请稍后重试。',
  NETWORK_ERROR: '暂时无法连接站点，请检查网络后重试。',
  TIMEOUT: '连接超时，请稍后重试。',
  BAD_REQUEST: '请检查密钥格式。',
  BAD_CATALOG: '站点返回的模型列表格式异常。',
  BAD_BALANCE: '站点返回的账单格式异常，请稍后重试。',
  STALE_PROFILE: '工作台连接已变化，请重新打开连接面板。',
  NO_CREDENTIAL: '请重新输入本站密钥。',
  CREDENTIAL_UNAVAILABLE: '系统安全存储不可用，请检查系统授权。',
}

function message(error: unknown) {
  const text = String(error)
  return Object.entries(errors).find(([code]) => text.endsWith(code))?.[1] ?? '连接失败，请稍后重试。'
}

type Props = { bridge: WorkbenchBridge; onClose: () => void; onChange: (clearDraft: boolean) => void }

function Balance({ bridge }: Pick<Props, 'bridge'>) {
  const [points, setPoints] = useState<AccountBalance | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function query() {
    if (loading) return
    setLoading(true)
    setError('')
    setPoints(null)
    try {
      setPoints(await bridge.queryBalance())
    } catch (reason) {
      setError(String(reason).endsWith('FORBIDDEN') ? '此密钥没有查询账单的权限。' : message(reason))
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="wb-balance">
      <div>
        <strong>已保存账户</strong>
        <button type="button" disabled={loading} onClick={query}>
          {loading ? '查询中…' : points ? '刷新余额' : '查询余额'}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {points && (
        <dl aria-label="账户积分" aria-live="polite">
          <div><dt>剩余积分</dt><dd>{points.remaining.toLocaleString('zh-CN')}</dd></div>
          <div><dt>总积分</dt><dd>{points.total.toLocaleString('zh-CN')}</dd></div>
          <div><dt>已用积分</dt><dd>{points.used.toLocaleString('zh-CN')}</dd></div>
        </dl>
      )}
    </section>
  )
}

export function Connection({ bridge, onChange, onClose }: Props) {
  const reusable = useStore((state) => canReuseProfile(state.settings))
  const modal = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [saved, setSaved] = useState<StoredConnection | null>(null)
  const [balanceRevision, setBalanceRevision] = useState(0)
  const [report, setReport] = useState<ConnectionResult | null>(null)
  const [busy, setBusy] = useState(true)
  const [connecting, setConnecting] = useState(false)
  const [error, setError] = useState('')
  const [removed, setRemoved] = useState(false)
  const [locked, setLocked] = useState(false)

  useEffect(() => {
    const dialog = modal.current!
    let active = true
    dialog.showModal()
    bridge
      .connectionStatus()
      .then(
        (value) => {
          if (active) setSaved(value)
        },
        (reason) => {
          if (active) {
            setLocked(String(reason).endsWith('CREDENTIAL_UNAVAILABLE'))
            setError(message(reason))
          }
        },
      )
      .finally(() => {
        if (active) setBusy(false)
      })
    return () => {
      active = false
      dialog.close()
    }
  }, [bridge])

  function cancel() {
    if (!connecting) return
    void bridge.cancelConnect().catch(() => setError('取消请求失败，请等待验证结果。'))
  }

  async function run(action: 'save' | 'reuse' | 'refresh' | 'remove') {
    if (busy) return
    const field = input.current!
    const key = action === 'save' ? field.value.trim() : ''
    field.value = ''
    setError('')
    setRemoved(false)
    setReport(null)
    setBalanceRevision(value => value + 1)
    setConnecting(action === 'save' || action === 'reuse')
    setBusy(true)
    try {
      if (action === 'remove') {
        await bridge.disconnect()
        setSaved(null)
        setRemoved(true)
        setLocked(false)
        onChange(true)
        return
      }
      const result =
        action === 'reuse'
          ? await reuseProfile(useStore.getState().settings, bridge)
          : action === 'save'
            ? await bridge.connect(key)
            : await bridge.refreshModels()
      setSaved(result)
      setReport(result)
      if (action === 'save' || action === 'reuse') {
        if (!result.unchanged) onChange(Boolean(saved) || locked)
        setLocked(false)
      }
    } catch (reason) {
      setError(message(reason))
    } finally {
      setConnecting(false)
      setBusy(false)
    }
  }

  return (
    <dialog
      className="wb-connection"
      ref={modal}
      aria-labelledby="wb-title"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose()
        else cancel()
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <header>
        <h2 id="wb-title">工作台连接</h2>
        <button type="button" disabled={busy} onClick={onClose}>
          关闭
        </button>
      </header>
      <p>{window.desktopWorkbenchPreview
        ? '只需一个本站 API Key。工作台向 vip.aittco.com 验证权限，发送任务时按本站规则计费。'
        : '可向 vip.aittco.com 查询模型权限、账户积分和 H3 视频进度。'}</p>
      {saved && (
        <p>
          已保存 {saved.mask} · {saved.persistent ? '系统加密存储' : '仅本次运行有效'}
        </p>
      )}
      {/* Remount on every connection operation so even same-mask replacements discard old replies. */}
      {saved && !busy && <Balance key={balanceRevision} bridge={bridge} />}
      {reusable && (
        <div className="wb-reuse">
          <button type="button" disabled={busy} onClick={() => run('reuse')}>
            使用当前本站配置
          </button>
          <small>验证后加密保存到工作台。旧版功能仍使用原配置，暂不删除原密钥。</small>
        </div>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void run('save')
        }}
      >
        <label htmlFor="workbench-key">本站 API Key</label>
        <input
          id="workbench-key"
          autoComplete="off"
          spellCheck={false}
          type="password"
          placeholder={saved ? '输入新密钥以替换' : '粘贴本站密钥'}
          ref={input}
          required
          maxLength={8192}
          disabled={busy}
        />
        <small>
          {saved || locked
            ? '换号或断开会中止对话、智能体和本地自检。已发请求仍可能计费。项目和草稿可用原密钥恢复。'
            : '首次连接成功后会停止正在运行的本地自检。'}
        </small>
        <footer>
          <button type="submit" disabled={busy}>
            验证并保存
          </button>
          {connecting && <button type="button" onClick={cancel}>取消连接</button>}
          {saved && (
            <button type="button" disabled={busy} onClick={() => run('refresh')}>
              刷新模型
            </button>
          )}
        </footer>
      </form>
      {busy && <p role="status">{connecting ? '正在验证连接，首次保存可能需要几秒。可按 Esc 取消。' : '正在检查连接…'}</p>}
      {error && <p role="alert">{error}</p>}
      {removed && <p role="status">已移除工作台密钥</p>}
      {report && (
        <section role="status">
          <strong>网关返回 {report.authorized} 个模型</strong>
          {report.unchanged && <p>已重新验证，保留当前任务和草稿。</p>}
          {report.models.length ? (
            <ul>
              {report.models.map((m) => (
                <li key={m.modelId}>{m.displayName}</li>
              ))}
            </ul>
          ) : !report.previewNames && (
            <p>{report.authorized ? '请在工作台输入框选择可用文本模型。其他原生线路尚未核验。' : '当前密钥没有可用模型。'}</p>
          )}
          {report.previewNames && <p>{report.previewNames.length
            ? `已授权的预览线路有 ${report.previewNames.join('、')}。请关闭此面板，在输入框下方选择模型并切换到智能体。`
            : '账户没有授权的智能体预览线路。可在输入框下方查看对话模型。'}</p>}
        </section>
      )}
      {(saved || locked) && (
        <button className="wb-forget" disabled={busy} onClick={() => run('remove')}>
          断开并移除密钥
        </button>
      )}
      <LegacyAudit bridge={bridge} connected={!!saved?.persistent && !busy} />
    </dialog>
  )
}
