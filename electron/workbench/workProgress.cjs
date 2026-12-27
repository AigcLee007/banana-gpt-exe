// Only compact, task-scoped facts go into the encrypted checkpoint. Raw command
// lines, environment, tool output and approvals must never be restored from here.
const { createHash } = require('node:crypto')
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const probes = new Set(['read_file', 'list_project', 'search_project', 'git_diff'])
const shells = new Set(['project_command', 'workspace_command', 'run_command'])

function checkKind({ program, args = [] }) {
  const script = args[0] === 'run' ? args[1] : args[0]
  if (program === 'node') {
    if (args[0] === '--test') return 'test'
    if (args[0] === '--check') return 'syntax'
    if (/^dist\//i.test(args[0])) return 'artifact'
  }
  if (['npm', 'pnpm', 'yarn'].includes(program) && ['build', 'test', 'lint', 'typecheck'].includes(script))
    return script
  return 'other'
}

function outcome(result) {
  if (result.skipped === true) return 'skipped'
  if (result.cancelled || result.timedOut || !Number.isInteger(result.exitCode)) return 'unknown'
  if (result.exitCode !== 0) return 'failed'
  if (result.truncated || result.incomplete || (result.tests && !result.tests.passed)) return 'incomplete'
  return 'exit0'
}

function workProgress(state, restored, prompt = '') {
  if (state.code !== 'edit') return
  const facts = state.workMemory = restored ? structuredClone(restored) : { revision: 0, files: [], checks: [] }
  for (const check of facts.checks) { check.historical = true; delete check.beforeDocs }
  // Only compare against the version returned by a confirmed edit in this process.
  // Never skip the underlying authorized read or retain the file contents here.
  const writes = new Map()
  function readResult(args, result) {
    const write = writes.get(args.path)
    if (!write || write.sent || result.error || args.offset !== 0 || result.next !== null ||
        result.version !== write.version || result.path !== args.path || !result.text ||
        Buffer.byteLength(result.text) < 640) return result
    const beforeDocs = verifiedBeforeDocs()
    if (!beforeDocs && !deliveryReceipt()) return result
    const summary = { path: args.path, version: result.version, unchanged: true, characters: result.text.length,
      ...(beforeDocs && { checkedAfterWrite: false }),
      preview: require('./taskContext.cjs').excerpt(result.text, 160),
      note: '版本与本轮写入一致，仅列首尾摘录。核对交付可沿用写入记录。需完整原文时再次读取同一路径和位置。' }
    if (Buffer.byteLength(JSON.stringify(summary)) >= Buffer.byteLength(JSON.stringify(result))) return result
    write.sent = true
    return summary
  }
  const observed = new Set(), outputs = new Map()
  let redundant = 0, repeat = false, lastPlan = false, editFailed = false, blocked = false, redirect = false
  // Detect repeated planning interleaved with different searches. A single new
  // query should not erase evidence of a stalled implementation step.
  let completedSteps = -1, replanned = false, revisited = 0, repeatedPages = 0
  const exploring = () => (replanned && revisited >= 2) || repeatedPages >= 2
  const current = c => !c.historical && c.revision === facts.revision
  const next = () => state.plan.find(p => p.status === 'in_progress') || state.plan.find(p => p.status === 'pending')
  // Mentions invite a review, never a write. A read-only reference, unchanged
  // document or terminal edit can be acknowledged without touching the file.
  const documents = new Map()
  const names = /[\x60"“「](?:\.\/)?([\p{L}\d._ /-]{1,157}\.md)[\x60"”」]|(?<![\w./\\:-])(?:\.\/)?((?:[\w.-]+\/)*[\w.-]+\.md|readme)(?![\w/\\-]|\.\w)/giu
  for (const [, quoted, plain] of prompt.matchAll(names)) {
    const name = quoted || plain
    if (name.length > 160 || name.split('/').some(part => !part || part === '.' || part === '..')) continue
    documents.set(/^readme$/i.test(name) ? 'README.md' : name, undefined)
    if (documents.size === 8) break
  }
  const pendingDocs = () => [...documents].filter(([path]) => !facts.files.includes(path))
    .map(([path, probe]) => ({ path, ...probe }))
  let checkpoint, review
  // A read or diff can evict the rejected update before the next plan attempt.
  // Keep only the reason, never the proposed plan or arbitrary tool text.
  let planRejected = false
  let rejectedAttempts = 0
  function reviewPlan({ steps, review }) {
    const docs = documentEvidence()
    if (docs?.previousExitZero.includes('test') && docs.previousExitZero.includes('build') && review !== 'reopen' &&
        steps.filter(s => s.status === 'completed').length < state.plan.filter(s => s.status === 'completed').length &&
        steps.some(s => s.status !== 'completed')) {
      return { saved: false, error: '仅修改了文档，请保留已完成步骤。文档不影响检查时用 review=docs_only 收尾。确需返工用 review=reopen。', documentReview: docs }
    }
    const receipt = deliveryReceipt()
    const pendingFiles = pendingDocs()
    if ((receipt || docs) && pendingFiles.length && review !== 'verified' && steps.every(p => p.status === 'completed')) {
      return { saved: false, error: '核对 pendingDocs。仅补用户要求的文档。无需写入或已另行核实时用 review=verified，文档影响验证时先复验。',
        pendingDocs: pendingFiles, ...(receipt ? { delivery: receipt } : { documentReview: docs }) }
    }
    if (!receipt || review === 'reopen') return
    const pending = state.plan.filter(p => p.status !== 'completed').map(p => p.step)
    const completed = rows => rows.filter(p => p.status === 'completed').length
    const delta = completed(steps) - completed(state.plan)
    const dropped = pending.filter(label => !steps.some(p => p.step === label))
    if (delta < 0 || dropped.length > delta) {
      return { saved: false, error: '测试和构建已退出 0，保留原计划。请先补齐待办。确有新问题或需调整步骤时用 review=reopen。',
        delivery: { ...receipt, previousPending: pending } }
    }
  }
  // Check only commands after the last opaque host command, which could have
  // modified the tree. Never reuse isolated, failed or restored checks.
  function recentHost() {
    const host = facts.checks.filter(c => current(c) && !c.isolated)
    return host.slice(host.map(c => c.kind).lastIndexOf('other') + 1)
  }
  function deliveryReceipt() {
    if (!facts.revision || blocked || editFailed) return
    const live = facts.checks.filter(current)
    if (live.some(c => c.status !== 'exit0')) return
    const recent = recentHost().map(c => c.kind)
    if (!recent.includes('test') || !recent.includes('build')) return
    return { files: [...facts.files], exitZero: ['test', 'build'],
      ...(checkpoint && completedSteps < checkpoint.completed && { previousPending: checkpoint.pending }) }
  }
  function refresh() {
    const live = facts.checks.filter(current)
    const reviewedDocs = ['docs_only', 'verified'].includes(review) && verifiedBeforeDocs()
    const checked = live.every(c => c.status === 'exit0') && recentHost().some(c => ['test', 'build'].includes(c.kind))
    const reviewed = !pendingDocs().length || review === 'verified'
    const phase = redirect ? 'redirect' : blocked || editFailed ? 'repair'
      : lastPlan && !next() && state.plan.length && facts.revision && reviewed && (checked || reviewedDocs) ? 'finish'
      : exploring() || repeat || redundant >= 3 ? 'advance' : live.length ? 'review' : facts.revision || state.plan.length ? 'implement' : 'plan'
    state.work = { phase, edits: facts.revision, exits: live.filter(c => c.status === 'exit0').length,
      issues: live.filter(c => !['exit0', 'skipped'].includes(c.status)).length,
      stale: facts.checks.filter(c => !current(c)).length }
  }
  refresh()
  function record({ name, args }, result) {
    redirect = false
    const invalidated = name === 'read_file' && writes.has(args.path) && writes.get(args.path).version !== result.version
    if (invalidated) {
      writes.delete(args.path)
      // A changed or unavailable file invalidates verification, including
      // advice retained across a later documentation-only edit.
      for (const c of facts.checks) { c.historical = true; delete c.beforeDocs }
      checkpoint = undefined
      planRejected = false
    }
    lastPlan = name === 'update_plan' && result.saved === true
    if (name === 'update_plan') planRejected = result.saved === false &&
      !result.pendingDocs && !!(result.delivery?.previousPending || result.documentReview)
    if (shells.has(name) || name === 'edit_file') planRejected = false
    // Searches and diffs can separate failed plan rewrites without advancing
    // the task. Redirect to the outstanding deliverable, never auto-approve.
    if (!planRejected) rejectedAttempts = 0
    else if (name === 'update_plan') rejectedAttempts++
    review = lastPlan ? args.review : undefined
    if (lastPlan) {
      if (review === 'reopen') checkpoint = undefined
      const completed = state.plan.filter(p => p.status === 'completed').length
      replanned = completed <= completedSteps
      if (!replanned) revisited = repeatedPages = 0
      if (deliveryReceipt() && (!checkpoint || completed >= checkpoint.completed)) {
        checkpoint = { completed, pending: state.plan.filter(p => p.status !== 'completed').slice(0, 4).map(p => p.step) }
      }
      completedSteps = completed
    }
    if (shells.has(name)) for (const path of documents.keys()) documents.set(path, undefined)
    if (documents.has(args.path)) {
      if (name === 'edit_file') documents.set(args.path, result.applied ? undefined : { unavailable: true })
      if (name === 'read_file' && !args.offset)
        documents.set(args.path, result.missing ? { missing: true } : result.error || !result.version
          ? { unavailable: true } : { version: result.version })
    }
    if (probes.has(name)) {
      const signature = hash([name, args, result.version || result])
      if (observed.has(signature)) {
        redundant++
        revisited++
        if (name === 'read_file' && result.version && result.text) repeatedPages++
      }
      else {
        observed.add(signature)
        if (observed.size > 96) observed.delete(observed.values().next().value)
        redundant = 0
      }
    }
    if (name === 'edit_file') {
      editFailed = !result.applied
      if (result.applied && result.path) {
        // Keep documentation-only evidence advisory. Docs can be build inputs,
        // so neither count this as a fresh check nor suppress an explicit tool call.
        const recent = recentHost()
        const docs = (/^(?:docs\/.*|readme|changelog)\.md$/i.test(result.path) || documents.has(result.path)) &&
          !facts.checks.some(c => current(c) && c.status !== 'exit0')
        for (const c of facts.checks) {
          if (docs && (recent.includes(c) || c.beforeDocs) && !c.isolated && !c.historical &&
              ['test', 'build', 'lint', 'typecheck'].includes(c.kind)) c.beforeDocs = true
          else delete c.beforeDocs
        }
        replanned = false
        revisited = repeatedPages = 0
        observed.clear()
        checkpoint = undefined
        facts.revision++
        writes.delete(result.path)
        if (result.version) writes.set(result.path, { version: result.version, sent: false })
        if (writes.size > 24) writes.delete(writes.keys().next().value)
        blocked = false
        facts.files = [...facts.files.filter(path => path !== result.path), result.path].slice(-24)
        while (Buffer.byteLength(JSON.stringify(facts.files)) > 2048) facts.files.shift()
        repeat = false
        redundant = 0
      }
    }
    if (shells.has(name)) for (const check of facts.checks) delete check.beforeDocs
    if (shells.has(name) && (args.action === 'run' || name === 'run_command')) {
      const id = hash([name === 'run_command' ? 'isolated' : 'host', args.cwd || '', args.program, args.args])
      const prior = facts.checks.find(c => c.id === id)
      const status = outcome(result)
      blocked = !['exit0', 'skipped'].includes(status)
      if (status !== 'skipped') {
        const same = prior && current(prior)
        const attempts = same ? prior.attempts + 1 : 1
        const { durationMs, ...stable } = result
        const signature = hash(stable)
        repeat = !!same && outputs.get(id) === signature
        if (!repeat && status === 'exit0' && checkKind(args) !== 'other') {
          replanned = false
          revisited = repeatedPages = 0
          observed.clear()
        }
        outputs.set(id, signature)
        facts.checks = [...facts.checks.filter(c => c.id !== id), { id, kind: checkKind(args), status,
          isolated: name === 'run_command', revision: facts.revision, attempts }].slice(-12)
        for (const key of outputs.keys()) if (!facts.checks.some(c => c.id === key)) outputs.delete(key)
      }
    }
    refresh()
    return invalidated
  }
  function documentEvidence() {
    if (editFailed || blocked || facts.checks.some(c => current(c) && c.status !== 'exit0')) return
    const checks = facts.checks.filter(c => c.beforeDocs)
    if (!checks.length || checks.some(c => c.status !== 'exit0')) return
    return { previousExitZero: checks.map(c => c.kind), checkedAfterWrite: false }
  }
  function verifiedBeforeDocs() {
    const checks = documentEvidence()?.previousExitZero
    return checks?.includes('test') && checks.includes('build')
  }
  function pauseReport() {
    if (!facts.revision) return []
    const rows = facts.files.map(path => '写入记录 · ' + path)
    for (const c of facts.checks) {
      const scope = c.beforeDocs ? '文档修改前，未复验' : current(c) ? '本次修改后' : '历史记录'
      const status = { exit0: '退出码 0', failed: '失败', incomplete: '结果不完整', unknown: '结果未知' }[c.status]
      rows.push(`${scope} · ${c.isolated ? '隔离副本' : '本机'} ${c.kind} · ${status || '未核实'}`)
    }
    for (const item of state.plan) if (item.status !== 'completed') rows.push('计划待办 · ' + item.step)
    return rows
  }
  function guidance() {
    const phase = state.work.phase
    if (phase === 'redirect') return '检测到相同操作循环，仍有计划未完成。停止重复当前操作，直接切换到下一项交付，或根据具体失败改换方案。确实阻塞时说明原因，不虚报完成。'
    if (phase === 'repair' && exploring()) return '检查失败或结果不完整，重复查阅未解决问题。先核实失败原因，定位后针对性修改。拒绝或副作用不明时不得重放。'
    if (phase === 'repair') return '最近操作未通过或结果不完整。先核查具体原因；拒绝或副作用不明时不得重放。'
    if (phase === 'finish') return '计划已标记完成。对照原始要求检查遗漏；无遗漏则直接交付结果，准确说明验证和未完成项。'
    const pending = pendingDocs()
    if (pending.length && (deliveryReceipt() || documentEvidence() || (lastPlan && !next())))
      return (state.mode === 'codex' && planRejected ? '重排未保存。原样保留步骤，先处理待核对文档。' : '') +
        (state.mode === 'codex' && (deliveryReceipt() || verifiedBeforeDocs())
          ? '测试和构建退出码为 0，先处理 pendingDocs（含 README 引用）。只补用户明确要求的交付物，不再盘点源码、查 Git 或重排计划。无需补写用 review=verified。'
          : '逐项核对 pendingDocs（含 README 等引用）。仅补用户明确要求的内容。无需补写用 review=verified。不要重排计划或盘点源码。') +
        (pending.some(p => p.missing) ? '仅 missing 可用 version=new、find 为空安全新建。' : '') +
        (state.mode === 'codex' && pending.some(p => !p.version && !p.missing && !p.unavailable)
          ? '状态未知且需要编辑时只读对应文档。' : '') +
        (pending.some(p => p.unavailable) ? 'unavailable 不代表缺失，不重试、不覆盖，说明阻碍。' : '') +
        (pending.some(p => p.version) ? '已有版本用唯一原文局部编辑，仅按需补读。' : '')
    if (verifiedBeforeDocs())
      return (planRejected ? '上次计划未保存，原样保留 plan 的步骤和顺序，只改 status。' : '') +
        '测试和构建仅在文档修改前通过，未复验。若交付齐全、文档不影响验证且用户未要求复验，直接用 review=docs_only 完成计划并注明范围。无需反复读文档或查差异。若文档参与验证或用户要求复验，执行必要检查。'
    if (planRejected && (deliveryReceipt() || documentEvidence()))
      return '上次计划回退或丢失待办，未保存。原样保留 plan 的全部 step 和顺序，逐项核实后只改 status，已完成项填 completed。只补实际遗漏，不重复读说明或查差异。确需重排用 review=reopen。核对测试和构建范围，注意文档修改前后的区别。'
    if (deliveryReceipt()) return '本机测试和构建命令均已返回 0，核对实际检查范围。对照原始要求、已写文件及 previousPending 只补遗漏交付物。若用户要求的说明文档尚缺，直接写入；无遗漏则完成计划并汇报。已写文件无需批量重读或再次查差异。没有新证据不要重做已验证的步骤，用户要求复验时照常执行。'
    if (exploring()) return '计划进度未变且多次重复查阅。不要重建计划、盘点目录或重新通读。优先检查 editContext 的版本和原文。按用户要求对一个已定位文件用 edit_file 做最小修改，或先添加复现测试。若仍缺少具体信息，按位置读取需要的片段。'
    if (phase === 'advance') return '本阶段已重复探索或验证。不要重新盘点项目。立即推进未交付项，已有证据足够时直接总结。'
    if (documentEvidence())
      return '最近仅通过编辑工具修改了说明文档。beforeDocs 是此前的检查，未重新执行。若文档不参与构建或测试且没有其他改动，直接复用并注明范围，用 review=docs_only 完成计划并总结。若文档是输入、用户要求复验或有疑问，做必要检查。'
    if (phase === 'review') return '复用当前版本的检查结果。只补缺失的验证及交付物，完成后直接答复。'
    return '沿用当前计划执行下一项具体工作，不要反复重建计划。'
  }
  function nextAction() {
    const hint = guidance()
    if (state.mode !== 'codex' || rejectedAttempts < 2 || (!deliveryReceipt() && !verifiedBeforeDocs())) return hint
    return '多次回退未保存。停止重新规划。若仍缺交付物，直接补齐；确有阻碍则说明具体缺口，不得虚报。' + hint
  }
  return {
    record, readResult, pauseReport, reviewPlan, documentEvidence, verifiedBeforeDocs, exploring, deliveryReceipt,
    checkReadme(missing) {
      const path = 'README.md'
      if (state.mode === 'codex' && deliveryReceipt() && documents.has(path) && !documents.get(path) &&
          !facts.files.includes(path) && missing?.()) documents.set(path, { missing: true })
    },
    epoch: () => facts.revision,
    redirect() { redirect = true; refresh() },
    ready: () => state.work.phase === 'finish',
    brief() {
      const checks = facts.checks.map(c => ({ kind: c.kind, status: c.status, count: c.attempts,
        ...(c.beforeDocs && { beforeDocs: true }), ...(c.isolated && { isolated: true }), ...(!current(c) && { historical: true }) }))
      const pending = pendingDocs()
      return { files: facts.files, checks, ...(pending.length && { pendingDocs: pending }), next: next()?.step, edits: facts.revision }
    },
    guidance: nextAction,
  }
}
module.exports = { workProgress }
