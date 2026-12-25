import type { TaskMode, TaskProgress } from './runtime/contracts'
import './taskRun.css'

const actions: Record<string, string> = {
  update_plan: '更新计划', calculate: '计算', inspect_text: '检查文字', search_history: '查询历史', read_history: '阅读历史',
  list_documents: '列出资料', search_documents: '检索资料', read_document: '阅读资料',
  list_project: '列出目录', search_project: '搜索项目', read_file: '读取文件',
  git_diff: '审阅 Git', edit_file: '编辑文件', run_command: '运行命令',
}
const labels = { in_progress: '进行中', pending: '待处理', completed: '已完成' }
export function toolLabel(protocol: TaskProgress['protocol'], mode?: TaskMode) {
  if (!mode || mode === 'chat') return '仅对话'
  if (mode === 'codex') return 'Codex App Server'
  return { messages: 'Claude 原生工具', gemini: 'Gemini 原生工具', responses: 'Responses 工具' }[protocol]
}

export type RunProps = {
  progress?: TaskProgress | null
  resumeLabel?: string
  onResume?: (id: string) => void
  openCode?: (panel: 'changes' | 'terminal') => void
}

export function TaskRun({ progress: state, resumeLabel, onResume, openCode, historical }: RunProps & { historical?: boolean }) {
  if (!state || (state.mode === 'chat' && !state.compressed && !state.previousModel && state.status === 'done')) return null
  const { activity, plan, requests, inputTokens, outputTokens, compressed, model, previousModel, status } = state
  const paused = status === 'paused'
  const tokens = inputTokens + outputTokens
  const priorRequests = state.priorRequests ?? 0
  const totalTokens = tokens + (state.priorTokens ?? 0)
  const last = activity.at(-1)
  const completed = plan.filter(item => item.status === 'completed').length
  return <section className="ats-agent-run" aria-label={historical ? `第 ${state.turn} 轮执行记录` : '本轮执行进度'} data-state={status}>
    <header>
      <strong>{state.mode === 'chat' ? '对话' : toolLabel(state.protocol, state.mode)}</strong>
      <span role="status">{paused ? '已暂停' : status === 'done' ? '已回复' : state.approval ? '等待确认' :
        state.liveCommand ? '正在运行命令' : requests ? '执行中' : '正在准备'}</span>
      {plan.length > 0 && <span>计划 {completed}/{plan.length}</span>}
    </header>
    <div className="ats-agent-run-info">
      <span>{previousModel && previousModel !== model ? `${previousModel} → ` : ''}{model}</span>
      <span>本次 {requests} 次请求</span>
      {tokens > 0 && <span title={`已报告输入 ${inputTokens}，输出 ${outputTokens}`}>{tokens.toLocaleString()} token</span>}
      {priorRequests > 0 && <span title="含上次中断前的请求，用量只统计模型已返回的数字">
        本轮累计 {priorRequests + requests} 次请求{totalTokens > 0 ? ` · 已报告 ${totalTokens.toLocaleString()} token` : ''}
      </span>}
      {!!compressed && <span title="保留首轮要求和最近对话，原始问答仍在本机">已压缩 {compressed} 轮</span>}
      {state.documents && <span>{status === 'running' ? '本次允许查阅项目资料' : '此次曾授权查阅项目资料'}</span>}
      {state.code && <span>{state.code === 'read' ? '目录只读' : '编程执行 · 逐次确认'}{status !== 'running' && ' · 授权已结束'}</span>}
    </div>
    {plan.length > 0 && <ol aria-label="模型计划">{plan.map(({ step, status: phase }, index) =>
      <li key={index} data-step={phase}><span>{phase === 'in_progress' && status !== 'running'
        ? paused ? '已暂停' : '未确认完成' : labels[phase]}</span>{step}</li>)}</ol>}
    {last && <details>
      <summary>{activity.length} 条工具记录 · {actions[last.name] ?? '项目操作'}　{last.detail}</summary>
      <ol aria-label="工具记录">{activity.map(({ name, detail, failed }, index) =>
        <li key={index} data-failed={failed}><span>{actions[name] ?? '项目操作'}</span>{detail}</li>)}</ol>
    </details>}
    {!!state.receipts?.length && <details className="ats-agent-receipts">
      <summary>模型请求明细 · 最近 {state.receipts.length} 次</summary>
      <ol aria-label="模型请求明细">{state.receipts.map(({ index, model, at, http, digest, input, output }) =>
        <li key={index}>
          <span>#{index}</span>
          <div>
            <div>{model} · {new Date(at).toLocaleString('zh-CN', { hour12: false })}</div>
            <div>{http ? `HTTP ${http}` : '未收到响应头'}{digest && <> · 编号摘要 <code>{digest}</code></>}</div>
            {input !== undefined && output !== undefined && <div>输入 {input} · 输出 {output} token</div>}
          </div>
        </li>)}
      </ol>
      <small>用量只统计模型已报告的数字。HTTP 状态仅表示网关响应，费用请以本站账单为准。</small>
    </details>}
    {!historical && state.code && openCode && <footer>
      <button onClick={() => openCode('changes')}>查看项目变更</button>
      {state.code === 'edit' && <button onClick={() => openCode('terminal')}>查看命令输出</button>}
    </footer>}
    {paused && !historical && <footer>
      <p>{resumeLabel ? `使用 ${resumeLabel} 接续原问题和可见进度。` : '请先选择模型和执行模式。'}
        {state.code && '如需继续使用项目工具，请重新核对目录并授权本轮权限。'}
        继续会发起新请求，可能计费。请先核对本站记录。</p>
      <button type="button" disabled={!onResume || !resumeLabel} onClick={() => onResume?.(state.id)}>继续本轮</button>
    </footer>}
  </section>
}
