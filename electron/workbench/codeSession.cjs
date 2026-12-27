const { createHash } = require('node:crypto')
const { createApprovals } = require('./approval.cjs')
const { projectFiles, safePath } = require('./tools/files.cjs')
const { gitReview, patch } = require('./tools/git.cjs')
const { terminalAvailable, validateCommand, checkSnapshot, runCommand } = require('./tools/terminal.cjs')

const exact = (obj, ...keys) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
  Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj, k))
const offset = (value, limit) => Number.isSafeInteger(value) && value >= 0 && value <= limit
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value)
const validGrant = grant => uuid(grant?.selection) && (
  (exact(grant, 'selection', 'access') && ['read', 'edit'].includes(grant.access)) ||
  (exact(grant, 'selection', 'access', 'token') && grant.access === 'edit' && uuid(grant.token)))
const validPolicy = request => (exact(request, 'revoke') && uuid(request.revoke)) ||
  (exact(request, 'selection', 'accountId', 'model', 'policy') && uuid(request.selection) && uuid(request.accountId) &&
    typeof request.model === 'string' && request.model.length > 0 && request.model.length <= 256 &&
    ['assist', 'full', 'host'].includes(request.policy))

// Classify validated, concrete proposals only. Never rely on a model's risk label.
function automatic(policy, tool, display) {
  if (policy === 'full' || policy === 'host') return tool === 'patch' || tool === 'shell'
  if (policy !== 'assist') return false
  if (tool === 'shell') return display.program === 'node' && ['--check', '--test'].includes(display.args[0])
  return tool === 'patch' && display.created && /\.(md|txt)$/i.test(display.path) && display.added <= 100
}
const validDecision = reply => exact(reply, 'runId', 'approvalId', 'decision') && uuid(reply.runId) &&
  uuid(reply.approvalId) && ['accept', 'decline'].includes(reply.decision)
const validUndo = request => exact(request, 'selection', 'runId', 'ids') && uuid(request.selection) && uuid(request.runId) &&
  Array.isArray(request.ids) && request.ids.length > 0 && request.ids.length <= 32 &&
  new Set(request.ids).size === request.ids.length && request.ids.every(uuid)
function validView(action) {
  if (!uuid(action?.selection)) return false
  const shape = (...keys) => exact(action, 'selection', 'kind', ...keys)
  switch (action.kind) {
    case 'list': return shape('folder', 'offset') && (action.folder === '' || safePath(action.folder)) && offset(action.offset, 2000)
    case 'search': return shape('query') && typeof action.query === 'string' && action.query.trim() && action.query.length <= 80
    case 'read': return shape('path', 'offset') && safePath(action.path) && offset(action.offset, 524288)
    case 'review': return shape()
    case 'change': return shape('id') && uuid(action.id)
    default: return false
  }
}
function describeProject(project) {
  return { label: project.label, selection: project.projectId,
    writable: projectFiles(project).writable, terminal: terminalAvailable() }
}
function openProject(scope, task, selection, { model = false } = {}) {
  const { project, projectSignal, key, paused } = scope.folder()
  if (project.projectId !== selection || projectSignal.aborted || (model && paused)) throw Error('PROJECT_UNAVAILABLE')
  const files = projectFiles(project, key)
  const journal = scope.storage.codeJournal(scope.project, task, files)
  const check = () => {
    projectSignal.throwIfAborted()
    scope.signal.throwIfAborted()
    files.verify()
  }
  async function view(action) {
    if (!validView(action) || action.selection !== selection) throw Error('BAD_REQUEST')
    check()
    let data
    switch (action.kind) {
      case 'list': data = await files.list(action.folder, action.offset, projectSignal); break
      case 'read': data = await files.read(action.path, action.offset); break
      case 'search': data = await files.search(action.query, projectSignal); break
      case 'change': data = journal.diff(action.id); break
      case 'review': {
        const git = await gitReview(project, files, key, projectSignal)
        data = { git, ...await journal.review() }
        break
      }
    }
    check()
    return data
  }
  return { project, files, key, journal, projectSignal, check, view }
}

const string = maxLength => ({ type: 'string', maxLength })
const integer = maximum => ({ type: 'integer', minimum: 0, maximum })
const path = { ...string(240), minLength: 1 }
const tool = (name, description, properties) => ({ name, description, parameters: {
  type: 'object', additionalProperties: false, properties, required: Object.keys(properties),
} })
const reads = [
  tool('list_project', '递归列出当前项目相对路径。根目录 folder 填空字符串，offset 首次为 0，再用 next。', {
    folder: string(240), offset: integer(2000),
  }),
  tool('search_project', '在本轮项目可读文本中按字面检索，最多返回 20 条匹配行。用结果中的 offset 调用 read_file 定位。', {
    query: { ...string(80), minLength: 1, pattern: '\\S' },
  }),
  tool('read_file', '读取相对路径 UTF-8 文件和 version。offset 首次为 0，后续用 next。路径用 / 分隔。', {
    path, offset: integer(524288),
  }),
  tool('git_diff', '只读查看 Git 暂存、未暂存和未跟踪差异。path 为空字符串时只返回摘要，指定文件查看补丁。', {
    path: string(240),
  }),
]
const edit = tool('edit_file', '申请一次修改。使用 read_file 或 search_project 的最新 version，find 是唯一原文，replace 是替换文字。新文件 version 填 new，find 留空。', {
  path, version: { type: 'string', pattern: '^(new|[a-f0-9]{64})$' }, find: string(16000), replace: string(16000),
})
const run = tool('run_command', '申请在隔离快照中运行 Node。args 用 ["--test"]、["--test","文件.js"]、["--check","文件.js"] 或 ["脚本.js"]。无网络、无 node_modules，不写回项目。', {
  program: { type: 'string', enum: ['node'] },
  args: { type: 'array', minItems: 1, maxItems: 24, items: { ...string(512), minLength: 1 } },
})
const projectCommand = tool('project_command',
  '在真实项目根目录运行已授权的结构化命令。run 前台执行，start 后台启动并等待本机端口，status/stop 查询或停止服务（program=node,args=[]）。除 start 外 port=0。npm install/ci/test/run build/run dev/start，node 脚本或测试，git init/status/diff/log/branch/switch/add/commit。每个参数单独传入，不支持 shell 拼接。', {
    action: { type: 'string', enum: ['run', 'start', 'status', 'stop'] },
    program: { type: 'string', enum: ['npm', 'node', 'git'] },
    args: { type: 'array', maxItems: 64, items: { ...string(1024), minLength: 1 } },
    port: integer(65535),
  })
const workspaceCommand = tool('workspace_command',
  '真实项目命令。cwd 为空字符串表示根目录，子包填 packages/app。run 前台或 start 端口服务，其余 port=0。PowerShell 的 args 为一条命令。cmd 持久控制台用 open、input（args 传一行）、read、close，除 input 外 args=[]，结果是最近输出，运行中不表示成功。', {
    cwd: string(240),
    program: { type: 'string', enum: ['npm', 'pnpm', 'yarn', 'git', 'node', 'powershell', 'cmd'] },
    action: { type: 'string', enum: ['run', 'start', 'open', 'input', 'read', 'close'] },
    args: { type: 'array', maxItems: 64, items: { ...string(1024), minLength: 1 } },
    port: integer(65535),
  })
const errors = {
  CONSOLE_CLOSED: '请先打开交互终端。',
  CONSOLE_BUSY: '已有终端，请先读取或关闭。',
  MANAGER_MISMATCH: '请使用 packageManager 指定的包管理器。',
  MANAGER_MISSING: '请安装对应的包管理器或 Corepack。',
  INVALID_PROJECT_COMMAND: '不支持该命令、工作目录或参数。请核对工作区工具说明。',
  PROJECT_PORT_BUSY: '已有服务或端口被占用，请先查询服务状态或更换端口。',
  HOST_UNAVAILABLE: '无法启动本机终端，请检查 Windows x64、.NET、Node.js 和 Git 安装。',
  PROJECT_GIT_ROOT: '请打开仓库根目录。不会向上查找其他仓库。',
  PROJECT_PACKAGE: '项目根目录缺少 package.json，未执行 npm。',

  CODE_REPLAY_CONFLICT: '已拦截重复修改。上次写入后文件已变更、已撤销或结果不明，请重新读取并核对，不要重复写入。',
  CODE_WRITE_CONFLICT: '文件版本变化或不可写，请重新读取并核对，勿覆盖人工修改。',
  CODE_WRITE_DISABLED: '当前无法启用安全写入。请检查 Windows x64、NTFS 文件事务和系统 .NET 编译器，未写入文件。',
  CODE_WRITE_UNKNOWN: '写入结果未确认，请核对本机文件和变更记录，勿自动重试。',
  CODE_EDIT_AMBIGUOUS: '找不到唯一原文，请重新读取文件并提供更多上下文。',
  CODE_SNAPSHOT_LIMIT: '项目快照超过限制，未运行。请缩小项目范围。',
  INVALID_COMMAND: '仅支持隔离 Node 测试、语法检查和项目脚本。',
  INVALID_SNAPSHOT: '隔离快照缺少目标或包含不可执行的文件，未启动。',
  TERMINAL_UNAVAILABLE: '无法确认隔离进程结果，请查看终端，勿自动重试。',
  CODE_REJECTED: '用户已拒绝或确认超时。本轮不要重试该操作。',
  CODE_DIFF_LIMIT: '无法完整展示差异，请缩小单次改动。',
  CODE_HISTORY_LIMIT: '本任务的编程记录空间不足，未执行。请先核对现有改动，再新建任务并重新选择项目。',
}
function forModel(result) {
  if (Buffer.byteLength(JSON.stringify(result)) <= 65536) return result
  // Truncate only model-facing copies. Keep context on both ends of a
  // failing test, and leave the local review and approved patch untouched.
  if (result.changes) {
    const changes = []
    let remaining = 62000
    for (const change of result.changes) {
      let copy = change
      if (change.diff && Buffer.byteLength(JSON.stringify(change)) > remaining)
        copy = { ...change, diff: change.diff.slice(0, 8000).toWellFormed(), truncated: true }
      if ((remaining -= Buffer.byteLength(JSON.stringify(copy)) + 1) < 0) break
      changes.push(copy)
    }
    return { ...result, changes, truncated: true }
  }
  const clip = value => value.length <= 4800 ? value : (value.slice(0, 3000) + '\n…\n' + value.slice(-1800)).toWellFormed()
  return { ...result, stdout: clip(result.stdout), stderr: clip(result.stderr), truncated: true, incomplete: true,
    summary: `${result.summary} · 模型收到的输出已截断，需核对本机终端` }
}

// Node's text reporter is advisory. Only use a complete, internally consistent
// footer from this run. An exit code remains independent of reported test counts.
function nodeTests(stdout, exitCode) {
  const output = stdout.replaceAll('\r\n', '\n')
  // The spec reporter appends assertion details after a failing summary.
  const failures = exitCode === 1 ? output.lastIndexOf('\n\n✖ failing tests:\n') : -1
  const report = failures < 0 ? output : output.slice(0, failures)
  const footer = /(?:^|\n)ℹ tests (\d+)\nℹ suites \d+\nℹ pass (\d+)\nℹ fail (\d+)\nℹ cancelled (\d+)\nℹ skipped (\d+)\nℹ todo (\d+)\nℹ duration_ms [\d.]+\n?$/.exec(report)
  if (!footer) return null
  const counts = footer.slice(1).map(Number)
  const [total, passed, failed, cancelled, skipped, todo] = counts
  if (!counts.every(Number.isSafeInteger) || total !== passed + failed + cancelled + skipped + todo ||
      (failures >= 0 && !failed && !cancelled)) return null
  return { total, passed, failed, cancelled, skipped, todo }
}
function commandReport(result, range, testing) {
  const { files, skipped } = range
  const tests = testing && !result.truncated ? nodeTests(result.stdout, result.exitCode) : null
  const incomplete = Boolean(skipped || result.truncated || result.cancelled || result.timedOut ||
    (testing && (!tests?.total || tests.skipped || tests.todo || tests.cancelled)))
  const details = [`复制 ${files} 个文件`]
  if (skipped) details.push(`跳过 ${skipped} 个文件`)
  if (testing) {
    details.push(!tests ? '测试数量未确认' : !tests.total ? '未发现测试' : `报告通过 ${tests.passed}/${tests.total} 项`)
    if (tests?.failed) details.push(`失败 ${tests.failed} 项`)
    if (tests?.skipped) details.push(`跳过 ${tests.skipped} 项测试`)
    if (tests?.todo) details.push(`待办 ${tests.todo} 项`)
    if (tests?.cancelled) details.push(`取消 ${tests.cancelled} 项`)
  }
  if (result.truncated) details.push('输出已截断')
  if (incomplete) details.push('验证范围不完整')
  return { ...result, ...range, ...(testing ? { tests } : {}), incomplete, summary: details.join(' · ') }
}

function createCodeSession({ observeWrite, context, access, policy, accountId, runId, groupId, recovery, frame, check, authorize, budget, notify, local = false }) {
  const { project, files, journal, key } = context
  const queue = createApprovals()
  const rejected = new Set()
  const tools = [...reads]
  if (access === 'edit' && files.writable) tools.push(edit)
  if (access === 'edit' && terminalAvailable()) tools.push(run)
  if (!local && policy?.host && access === 'edit' && terminalAvailable()) tools.push(projectCommand, workspaceCommand)
  const closing = new AbortController()
  let tail = Promise.resolve(), pending
  function current(signal) {
    signal.throwIfAborted()
    check()
    context.check()
    if (!frame.current()) throw Error('STALE_PROFILE')
  }
  function gates(tool, signal) {
    current(signal)
    return { project: !context.projectSignal.aborted, workspace: !closing.signal.aborted, account: Boolean(accountId),
      model: access === 'edit', system: frame.current(), budget: budget(),
      sandbox: tool === 'patch' ? files.writable : terminalAvailable() }
  }
  function decide(reply, sender) {
    if (!validDecision(reply) || reply.runId !== runId || !pending || pending.id !== reply.approvalId ||
        sender?.windowId !== frame.windowId) return false
    const { finish } = pending
    if (!sender.current() || !frame.current()) { finish(null); return false }
    finish(reply)
    return true
  }
  async function ask(id, tool, parameters, targetVersion, display, signal, confirm = false) {
    const args = JSON.stringify(parameters)
    const fingerprint = createHash('sha256').update(args).digest('hex')
    if (rejected.has(fingerprint)) throw Error('CODE_REJECTED')
    const action = { tool, runId, accountId, toolCallId: id, projectId: project.projectId,
      windowId: frame.windowId, permission: 'ask', mode: 'code', args, targetVersion }
    const approvalId = queue.request(action, gates(tool, signal))
    if (!approvalId) throw Error('WORKBENCH_DENIED')
    const expires = Date.now() + 60000
    const deadline = performance.now() + 60000
    const auto = !confirm && !local && automatic(policy?.mode, tool, display)
    if (auto) policy.check()
    const reply = auto ? null : await new Promise((resolve, reject) => {
      const finish = value => {
        pending = undefined
        clearTimeout(timer)
        signal.removeEventListener('abort', abort)
        resolve(value)
      }
      const abort = () => finish(null)
      const timer = setTimeout(abort, 60000)
      pending = { id: approvalId, finish }
      signal.addEventListener('abort', abort, { once: true })
      try { notify({ approval: { ...display, runId, approvalId, expires, label: project.label, ...(local && { local }) } }) }
      catch (error) { reject(error); abort() }
    })
    current(signal)
    notify({})
    const approved = auto ? queue.authorizePolicy(approvalId, action, gates(tool, signal))
      : queue.resolve(reply ?? { approvalId }, action, gates(tool, signal))
    if (!approved) {
      rejected.add(fingerprint)
      throw Error('CODE_REJECTED')
    }
    // A user-initiated local operation never contacts the model service.
    if (!local) await authorize(signal)
    const recheck = () => {
      current(signal)
      if (auto) policy.check()
      if (Date.now() >= expires || performance.now() >= deadline || !budget()) {
        rejected.add(fingerprint)
        throw Error('CODE_REJECTED')
      }
    }
    recheck()
    return recheck
  }
  async function dispatch({ id, name, args }, signal) {
    current(signal)
    switch (name) {
      case 'list_project': {
        const data = await files.list(args.folder, args.offset, signal)
        return [data, `列出 ${data.entries.length} 项`]
      }
      case 'search_project': {
        const forEdit = access === 'edit' && files.writable
        const data = await files.search(args.query, signal, forEdit)
        data.matches = data.matches.map(({ path, line, excerpt, offsets, version, context }) => ({
          path, line, excerpt, offset: offsets.at(-1), ...(forEdit && { version, context }),
        }))
        return [data, `找到 ${data.matches.length} 处匹配`]
      }
      case 'read_file': {
        const data = await files.read(args.path, args.offset, access === 'edit' && files.writable && args.offset === 0)
        return [data, `已读 ${data.text.length} 个字符`]
      }
      case 'git_diff': {
        const data = await gitReview(project, files, key, signal)
        data.changes = args.path ? data.changes.filter(item => item.path === args.path)
          : data.changes.map(({ diff, ...summary }) => summary)
        return [forModel(data), data.status === 'ready' ? `检查 ${data.changes.length} 项差异`
          : data.status === 'none' ? '未找到 Git 仓库' : 'Git 审阅不可用']
      }
      case 'edit_file': {
        const guard = await recovery?.guard(args)
        current(signal)
        if (guard?.skip) return [{ path: args.path, skipped: true, previous: guard.status,
          detail: '本轮此前已执行同一修改，本次未写入。请按当前文件继续。' }, '已跳过重复修改']
        const proposal = await files.propose(args)
        const diff = patch(proposal.before, proposal.after)
        if (diff.truncated || !diff.diff) throw Error('CODE_DIFF_LIMIT')
        const recheck = await ask(id, 'patch', { path: args.path, find: args.find, replace: args.replace },
          `${proposal.parent}:${proposal.version}`, { kind: 'edit', path: args.path, created: args.version === 'new', ...diff }, signal, guard?.confirm)
        current(signal)
        const latest = await files.propose(args)
        if (proposal.parent !== latest.parent || proposal.after !== latest.after) throw Error('CODE_WRITE_CONFLICT')
        current(signal)
        const version = await journal.apply(runId, id, proposal, groupId, recheck, local, args)
        recovery?.updated(args, version)
        observeWrite?.(args.path, proposal.after, version)
        return [{ path: args.path, version, applied: true, added: diff.added, removed: diff.removed },
          `已写入 1 个文件 · +${diff.added} −${diff.removed}`]
      }
      case 'workspace_command':
      case 'project_command': {
        const { validateProjectCommand } = require('./tools/projectTerminal.cjs')
        validateProjectCommand(args)
        if (JSON.stringify(args).includes(context.key)) throw Error('INVALID_PROJECT_COMMAND')
        policy.check()
        const { program, args: argv, action, port } = args
        const command = { program, args: argv, hostAction: action, port, cwd: args.cwd || '' }
        const prior = recovery?.command(command)
        if (prior?.skip) return [{ skipped: true, previousExitCode: prior.exitCode, previousAt: prior.at,
          detail: '续接前相同命令已成功，本次未执行。历史退出码不代表当前状态，请读取产物或 Git 状态核实。' },
          program + ' · 已跳过续接前成功的命令']
        const recheck = await ask(id, 'shell', args, files.rootId, { kind: 'command', ...command, prior }, signal, !!prior)
        const commandId = journal.beginCommand(runId, id, command, groupId)
        const state = { ...command, id: commandId, runId, at: Date.now(), stdout: '', stderr: '' }
        notify({ liveCommand: state })
        let last = 0
        let result
        try {
          result = await policy.host.execute(args, signal, () => { current(signal); policy.check(); if (!budget()) throw Error('CODE_REJECTED') },
            output => {
              if (signal.aborted || Date.now() - last < 160) return
              last = Date.now()
              try { notify({ liveCommand: { ...state, stdout: output.stdout, stderr: output.stderr } }) }
              catch { closing.abort() }
            }, recheck, runId)
        } catch (error) {
          recovery?.recorded(command, { exitCode: null })
          journal.finishCommand(commandId, { exitCode: null, stdout: '', stderr: errors[error.message] || '命令未完成',
            incomplete: true, summary: '本机命令未完成' })
          throw error
        }
        const failed = action === 'run' ? result.exitCode !== 0 : action === 'start' && !result.running
        const summary = program === 'cmd' ? result.running ? '交互终端运行中' : '交互终端已关闭' :
          action === 'run' ? result.timedOut ? '命令超时' : result.cancelled ? '命令已停止' :
          '本机退出码 ' + (result.exitCode ?? '未知') : result.running ? '本机服务运行中 · 端口 ' + result.port :
          failed ? '启动失败，服务未就绪' : '本机服务已停止'
        const report = { ...result, summary, incomplete: failed || !!result.truncated }
        journal.finishCommand(commandId, report)
        recovery?.recorded(command, report)
        current(signal)
        notify({})
        return [forModel(report), program + ' · ' + summary, failed]
      }
      case 'run_command': {
        const cmd = validateCommand(args)
        const snap = await files.snapshot(signal)
        checkSnapshot(snap, cmd.args)
        const range = { files: snap.files.length, skipped: snap.skipped }
        const recheck = await ask(id, 'shell', cmd, snap.version, { kind: 'command', ...cmd, ...range, timeoutMs: 15000 }, signal)
        if ((await files.snapshot(signal)).version !== snap.version) throw Error('CODE_WRITE_CONFLICT')
        recheck()
        const command = { ...cmd, ...range, ...(local && { local }) }
        const commandId = journal.beginCommand(runId, id, command, groupId)
        const state = { ...command, id: commandId, runId, at: Date.now(), stdout: '', stderr: '' }
        notify({ liveCommand: { ...state } })
        current(signal)
        const redact = data => {
          const clean = { ...data }
          for (const stream of ['stdout', 'stderr']) if (clean[stream].includes(key)) clean[stream] = '[已隐藏敏感输出]'
          return clean
        }
        let lastUpdate = -Infinity
        const result = await runCommand({ ...cmd, snapshot: snap, signal, onOutput({ stream, text }) {
          if (signal.aborted) return
          current(signal)
          state[stream] += text
          if (performance.now() - lastUpdate >= 50) {
            lastUpdate = performance.now()
            notify({ liveCommand: redact(state) })
          }
        } })
        const safeResult = commandReport(redact(result), range, cmd.args[0] === '--test')
        journal.finishCommand(commandId, safeResult)
        current(signal)
        notify({})
        const outcome = result.timedOut ? '命令超时' : result.cancelled ? '命令已停止'
          : `退出码 ${result.exitCode ?? '未知'} · ${result.durationMs} ms`
        const reported = local ? safeResult : forModel(safeResult)
        return [reported, `${outcome} · ${reported.summary}`,
          result.exitCode !== 0 || reported.incomplete || !!reported.tests?.failed]
      }
      default: throw Error('BAD_TOOL_ARGUMENTS')
    }
  }
  function execute(call, lifetime) {
    if (!tools.some(t => t.name === call.name)) throw Error('BAD_TOOL_ARGUMENTS')
    const signal = AbortSignal.any([lifetime, context.projectSignal, closing.signal])
    const next = tail.then(async () => {
      let response
      try { response = await dispatch(call, signal) }
      catch (error) {
        current(signal)
        if (call.name === 'read_file' && error.message === 'CODE_FILE_MISSING') {
          notify({})
          return [{ error: '目标文件不存在。', missing: true }, '目标文件不存在', true]
        }
        if (!Object.hasOwn(errors, error.message) && !['CODE_FILE_UNAVAILABLE', 'ENOENT', 'EACCES', 'EPERM', 'ENOTDIR'].includes(error.code || error.message))
          throw error
        const message = errors[error.message] || '无法处理此文件，请检查相对路径、文件类型及大小。'
        notify({})
        return [{ error: message }, message, true]
      }
      current(signal)
      return response
    })
    tail = next.then(() => {}, () => closing.abort())
    return next
  }
  return { tools, execute, decide, async close() {
    closing.abort()
    queue.revoke()
    await tail
  } }
}

module.exports = { createCodeSession, describeProject, openProject, validView, validUndo, validGrant, validDecision, validPolicy }
