import type { TaskMode, TaskProgress } from './runtime/contracts'
import { yuan } from './AgentBudget'
import './taskRun.css'

const actions: Record<string, string> = {
  update_plan: '更新计划', calculate: '计算', inspect_text: '检查文字', search_history: '查询历史', read_history: '阅读历史',
  list_documents: '列出资料', search_documents: '检索资料', read_document: '阅读资料',
  list_project: '列出目录', search_project: '搜索项目', read_file: '读取文件',
  git_diff: '审阅 Git', edit_file: '编辑文件', run_command: '运行命令', project_command: '本机终端', workspace_command: '工作区命令',
}
const phases = { plan: '准备任务', implement: '推进修改', review: '核对结果', advance: '推进待办',
  redirect: '调整执行步骤', repair: '排查问题', finish: '整理交付' }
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
  if (!state || (!state.budget && (state.mode === 'chat' || state.code === 'read') && !state.activity.length &&
    !state.compressed && !state.previousModel && state.status === 'done' && state.requests <= 1)) return null
  const { activity, plan, requests, inputTokens, outputTokens, compressed, model, previousModel, status } = state
  const paused = status === 'paused'
  const tokens = inputTokens + outputTokens
  const priorRequests = state.priorRequests ?? 0
  const totalTokens = tokens + (state.priorTokens ?? 0)
  const last = activity.at(-1)
  const reads = activity.filter(item => item.name === 'read_file' && !item.failed)
  const files = [...new Set(reads.flatMap(item => item.file ? [item.file] : []))]
  const completed = plan.filter(item => item.status === 'completed').length
  return <section className="ats-agent-run" aria-label={historical ? `第 ${state.turn} 轮执行记录` : '本轮执行进度'} data-state={status}>
    <header>
      <strong>{state.mode === 'chat' ? '对话' : toolLabel(state.protocol, state.mode)}</strong>
      <span role="status">{paused ? '已暂停' : status === 'done' ? '已回复' : state.approval ? '等待确认' :
        state.liveCommand ? '正在运行命令' : state.work && requests ? phases[state.work.phase] : requests ? '执行中' : '正在准备'}</span>
      {plan.length > 0 && <span>计划 {completed}/{plan.length}</span>}
    </header>
    <div className="ats-agent-run-info">
      <span>{previousModel && previousModel !== model ? `${previousModel} → ` : ''}{model}</span>
      <span>本次 {requests} 次请求</span>
      {tokens > 0 && <span title={`已报告输入 ${inputTokens}，输出 ${outputTokens}`}>{tokens.toLocaleString()} token</span>}
      {priorRequests > 0 && <span title="含上次中断前的请求，用量只统计模型已返回的数字">
        本轮累计 {priorRequests + requests} 次请求{totalTokens > 0 ? ` · 已报告 ${totalTokens.toLocaleString()} token` : ''}
      </span>}
      {state.work && (state.work.edits > 0 || state.work.exits > 0 || state.work.issues > 0 || state.work.stale > 0) &&
        <span title="统计本轮写入次数和最近命令。修改或重启前的命令归入历史，退出码为零仍需核对产物。">
          写入 {state.work.edits} 次 · 命令正常退出 {state.work.exits} 项
          {!!state.work.issues && ` · 待核对 ${state.work.issues} 项`}
          {!!state.work.stale && ` · 历史 ${state.work.stale} 项`}
        </span>}
      {!!state.compactions && <span>工具上下文已压缩 {state.compactions} 次</span>}
      {!!state.contextSavedBytes && <span title="与完整保留工具历史相比估算的 JSON 字节差值，非计费 token">累计少传约 {Math.round(state.contextSavedBytes / 1024)} KiB</span>}
      {state.recovery && <span>续接核对写入 {state.recovery.verified} 个文件
        {!!state.recovery.review && ` · ${state.recovery.review} 个需复核`}
        {!!state.recovery.more && ` · 另 ${state.recovery.more} 个写入前核对`}</span>}
      {!!state.skippedCommands && <span>已跳过 {state.skippedCommands} 次重复命令</span>}
      {!!state.duplicates && <span>已跳过 {state.duplicates} 次重复修改</span>}
      {!!state.restored && <span>续接已核对 {state.restored} 处文件内容</span>}
      {state.budget && <>
        <span>预估已用 {yuan(state.budget.spent)} / {yuan(state.budget.limit)}</span>
        {status === 'running' && state.budget.held > 0 && <span>本次预留 {yuan(state.budget.held)}</span>}
        {(state.budget.uncertain > 0 || (status !== 'running' && !!state.budget.held)) &&
          <span>未核实 {yuan(state.budget.uncertain + (status === 'running' ? 0 : state.budget.held))}</span>}
      </>}
      {!!compressed && <span title="保留首轮要求和最近对话，原始问答仍在本机">已压缩 {compressed} 轮</span>}
      {state.documents && <span>{status === 'running' ? '本次允许查阅项目资料' : '此次曾授权查阅项目资料'}</span>}
      {state.code === 'edit' && <span>编程执行 · {status !== 'running' ? '已结束' : state.approvalPolicy === 'host' ? '本机终端' : state.approvalPolicy === 'full' ? '完全访问' : state.approvalPolicy === 'assist' ? '帮我批准' : '请求批准'}</span>}
      {state.code && (files.length ? <span title={files.join('\n')}>已读 {files.length} 个文件 · <bdi>{files.slice(0, 3).join('、')}{files.length > 3 && '…'}</bdi></span> :
        reads.length ? <span>读取文件 {reads.length} 次</span> :
        activity.some(item => item.name === 'read_file') && <span>未读到文件</span>)}
    </div>
    {plan.length > 0 && <ol aria-label="模型计划">{plan.map(({ step, status: phase }, index) =>
      <li key={index} data-step={phase}><span>{phase === 'in_progress' && status !== 'running'
        ? paused ? '已暂停' : '未确认完成' : labels[phase]}</span>{step}</li>)}</ol>}
    {last && <details>
      <summary>{activity.length} 条工具记录 · {actions[last.name] ?? '项目操作'}　{last.detail}</summary>
      <ol aria-label="工具记录">{activity.map(({ name, detail, failed, file }, index) =>
        <li key={index} data-failed={failed}><span>{actions[name] ?? '项目操作'}</span>
          <div>{file && <bdi>{file} · </bdi>}{detail}</div></li>)}</ol>
    </details>}
    {!!state.receipts?.length && <details className="ats-agent-receipts">
      <summary>模型请求明细 · 最近 {state.receipts.length} 次</summary>
      <ol aria-label="模型请求明细">{state.receipts.map(({ index, model, at, http, digest, input, output }) =>
        <li key={index}>
          <span>#{index}</span>
          <div>
            <div>{model} · {new Date(at).toLocaleString('zh-CN', { hour12: false })}</div>
            <div>{http ? `HTTP ${http}` : '未收到响应头'}{digest && <> · 编号摘要 <code>{digest}</code></>}</div>
            {input === undefined && (paused || historical) && <div>用量未确认，可能已计费</div>}
            {input !== undefined && output !== undefined && <div>输入 {input} · 输出 {output} token</div>}
          </div>
        </li>)}
      </ol>
      <small>用量只统计模型已报告的数字。HTTP 状态仅表示网关响应，费用请以本站账单为准。</small>
    </details>}
    {!historical && state.code === 'edit' && openCode && <footer>
      <button onClick={() => openCode('changes')}>查看项目变更</button>
      <button onClick={() => openCode('terminal')}>查看命令输出</button>
    </footer>}
    {paused && !historical && <footer>
      {state.code && (state.interrupted || state.disconnected) && <p role="status">
        {state.disconnected ? '连接中断或结果未确认。' : '上次执行中断。'}已保存进度，未自动重发。
        {state.code === 'edit' && '重新授权原项目后，续接会核对已记录的文件修改。'}
      </p>}
      <p>{resumeLabel ? `使用 ${resumeLabel} 接续原问题和可见进度。` : '请先选择模型和执行模式。'}
        {state.code === 'edit' && '如需继续修改或运行，请核对当前编程权限。'}
        继续会发起新请求，可能计费。请先核对本站记录。</p>
      <button type="button" disabled={!onResume || !resumeLabel} onClick={() => onResume?.(state.id)}>继续本轮</button>
    </footer>}
  </section>
}
