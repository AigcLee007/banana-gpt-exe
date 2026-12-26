import { workbenchImageEstimate } from './approval'
import { estimateVideoCredits, normalizeVideoParams } from '../../lib/videoModels'
import { PromptAssistant } from './PromptAssistant'
import { PlanSources, projectFile } from './PlanSources'
import { useEffect, useRef, useState } from 'react'
import { sendTextInput } from '../../lib/nativeAgent'
import { withDesktopWork } from '../../lib/desktopWorkActivity'
import { useStore } from '../../store'
import { belongsToProjectVideo, useVideoStore } from '../../videoStore'
import { TextPicker, type TextChoice } from '../TextChat'
import { canPersistDraft } from '../workspaceStore'
import { imageFile, originalImage } from './imageCreation'
import { imageHistory, imageKey } from './imageHistory'
import { useCreationDraft } from './drafts'
import { localPlan, siteGoal, planningRequest, type Plan, type Step } from './planning'
import type { CreationProps } from './types'
import { type ImageQueue, useJobs } from './queue'
import './tasks.css'
import { SiteDelivery } from './SiteDelivery'
import { siteSteps } from './site'

export type Identity = Pick<CreationProps, 'owner' | 'project' | 'session' | 'task'>
type Props = {
  writeSite?: import('./SiteDelivery').WriteSite
  write?: (html: string) => void
  identity: Identity
  draft: string
  selectModel: (choice?: TextChoice) => void
  connect: () => void
  choice?: TextChoice
  queue: ImageQueue
  launch: (step: Step, file?: File) => void
}
function estimatePlan(steps: Step[]) {
  let total = 0
  for (const step of steps) {
    if (step.tool === 'image') {
      const price = workbenchImageEstimate('gpt-image-2', '1K')
      if (price == null) return '图片价格待核对'
      total += price * (step.count ?? 1)
    } else {
      if (step.reference?.assetId.startsWith('media:')) return '需在视频页读取参考时长后核价'
      const first = !!(step.source || step.reference)
      const params = normalizeVideoParams({ duration: step.seconds ?? 5 }, 'MiniMax-H3', first ? 'i2v' : 't2v')
      const price = estimateVideoCredits(
        'MiniMax-H3',
        params.duration,
        params.resolution,
        Number(first),
        0,
        params.n,
      )
      if (!price) return '视频价格待核对'
      total += price
    }
  }
  return `按默认 GPT Image 2 特价 1K 和 H3 支持时长估算 ${Number(total.toFixed(3))} 积分`
}
const empty: Plan = { goal: '', steps: [] }
export function CreativePlan({ writeSite, write, identity, draft, choice, queue, launch, selectModel, connect }: Props) {
  const [plan, setPlan] = useState(empty)
  const [busy, setBusy] = useState(false)
  const [error, warn] = useState('')
  const [review, setReview] = useState(false)
  const [goal, setGoal] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const controller = useRef<AbortController | null>(null)
  const alive = useRef(false)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      controller.current?.abort()
    }
  }, [])
  const videos = useVideoStore((s) => s.tasks)
  const jobs = useJobs(queue)
  const ready = useCreationDraft(identity, 'plan', plan, (saved) => {
    if (
      typeof saved.goal === 'string' &&
      Array.isArray(saved.steps) &&
      saved.steps.length <= 6 &&
      saved.steps.every(
        (s) => ['image', 'video'].includes(s.tool) && typeof s.prompt === 'string' && typeof s.id === 'string',
      )
    )
      setPlan(saved)
  })
  const valid = (text: string) => canPersistDraft(useStore.getState().settings, text)
  const open = () => {
    setGoal(plan.goal || draft)
    warn('')
    setReview(false)
    dialog.current?.showModal()
  }
  const [show, setShow] = useState(false)
  function images() {
    try {
      return imageHistory(imageKey(identity))
    } catch {
      return []
    }
  }
  const history = show ? images() : []
  const outputs = (id: string) => [...new Set(history.filter((i) => i.stepId === id).flatMap((i) => i.outputs))]
  const siteIds = plan.steps.slice(0, 3).map(step => {
    if (step.tool === 'video') return videos.find(v => belongsToProjectVideo(v,identity.owner,identity.project)
      && v.workbench?.task === identity.task && v.workbench.stepId === step.id && v.status === 'done' && v.outputVideoId)?.outputVideoId || ''
    const ids = outputs(step.id)
    return step.selected && ids.includes(step.selected) ? step.selected : ids.length === 1 ? ids[0] : ''
  })
  const edit = (id: string, patch: Partial<Step>) =>
    setPlan((p) => ({ ...p, steps: p.steps.map((s) => (s.id === id ? { ...s, ...patch } : s)) }))
  function addStep(tool: Step['tool']) {
    if (busy || review || plan.steps.length >= 6 || !valid(goal) || goal.length > 4000) return
    const source =
      tool === 'video'
        ? plan.steps
            .slice()
            .reverse()
            .find((item) => item.tool === 'image')?.id
        : undefined
    setPlan({ goal, steps: [...plan.steps, { id: crypto.randomUUID(), tool, prompt: '', source }] })
  }
  async function request() {
    if (!choice || !valid(goal) || !goal.trim() || controller.current) return
    const abort = (controller.current = new AbortController())
    setBusy(true)
    warn('')
    setReview(false)
    try {
      const result = await withDesktopWork(() =>
        sendTextInput(
          choice.accountId,
          choice.model,
          [{ role: 'user', content: planningRequest(goal) }],
          abort.signal,
          () => {},
        ),
      )
      if (!valid(result.text)) throw Error()
      if (!abort.signal.aborted) setPlan({ goal, steps: siteSteps(goal,result.text) })
    } catch {
      warn(
        abort.signal.aborted
          ? '已停止规划，请核对本站消耗。'
          : '规划未成功或格式不合要求，请核对本站记录，可改用本机拆分。',
      )
    } finally {
      setBusy(false)
      controller.current = null
    }
  }
  async function run(step: Step) {
    if (plan.paused || busy || !valid(step.prompt)) return
    setBusy(true)
    warn('')
    try {
      const source = plan.steps.find((item) => item.id === step.source)
      if (step.source && (!source?.selected || !outputs(step.source).includes(source.selected))) throw Error()
      const file = step.reference
        ? await projectFile(identity, step.reference, new AbortController().signal)
        : source?.selected
          ? imageFile(await originalImage(source.selected))
          : undefined
      if (alive.current && dialog.current?.open) {
        dialog.current.close()
        launch(step, file)
      }
    } catch {
      warn('请检查原件是否仍在项目中，重新选择素材或前序图片。')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <button
        className="wb-launch"
        disabled={!ready}
        onClick={() => {
          setShow(true)
          open()
        }}
      >
        创作计划{plan.steps.length ? ` · ${plan.steps.length}` : ''}
      </button>
      <dialog
        ref={dialog}
        className="wb-sheet"
        aria-label="创作计划"
        onClose={(event) => {
          if (event.target !== event.currentTarget) return
          setShow(false)
          controller.current?.abort()
        }}
      >
        <header>
          <strong>创作计划</strong>
          {show && <TextPicker chatOnly running={busy || review} session={identity.session} choice={choice} select={selectModel}
            connect={() => { dialog.current?.close(); connect() }} /> }
          <button onClick={() => dialog.current?.close()}>关闭计划</button>
        </header>
        <p>本机按关键词拆分，或让已选模型规划。每一步都由你核对参数并单独确认费用。</p>
        <textarea
          aria-label="创作目标"
          rows={3}
          maxLength={4000}
          value={goal}
          disabled={busy || review}
          onChange={(e) => setGoal(e.target.value)}
          placeholder="例如，先画一张春茶海报，再用这张图制作短片"
        />
        <div className="wb-tools">
          <button
            disabled={busy || review || !goal.trim() || !valid(goal) || goal.length > 4000}
            onClick={() => {
              setPlan(localPlan(goal))
              warn('')
            }}
          >
            {plan.steps.length ? '重新拆分并替换' : '本机拆分'}
          </button>
          {busy ? (
            <button onClick={() => controller.current?.abort()}>停止规划</button>
          ) : review && choice ? (
            <>
              <span>
                {choice.label} · {choice.mask} · 将发送目标，按本站计费并替换计划
              </span>
              <button onClick={request}>确认请求规划</button>
              <button onClick={() => setReview(false)}>返回修改</button>
            </>
          ) : (
            <button
              disabled={!choice || !goal.trim() || !valid(goal) || goal.length > 4000}
              onClick={() => setReview(true)}
            >
              {choice ? '让模型规划' : '请先在上方选择模型'}
            </button>
          )}
          {draft && (
            <button disabled={busy || review} onClick={() => setGoal(draft)}>
              读入当前草稿
            </button>
          )}
        </div>
        {show && (
          <PlanSources
            identity={identity}
            disabled={busy || review}
            append={(text) => {
              const next = [goal, text].filter(Boolean).join('\n')
              if (next.length > 4000 || !valid(next)) {
                warn('请缩短摘录或移除敏感内容后再加入。')
                return false
              }
              setGoal(next)
              warn('')
              return true
            }}
          />
        )}
        {(!valid(goal) || goal.length > 4000) && <p role="alert">请移除敏感信息并将目标缩短到 4000 字以内。</p>}
        {error && <p role="alert">{error}</p>}
        {!!plan.steps.length && (
          <div className="wb-tools">
            <button disabled={busy || review} onClick={() => setPlan({ ...plan, paused: !plan.paused })}>
              {plan.paused ? '继续计划' : '暂停计划'}
            </button>
            <small>
              {plan.paused
                ? '已暂停新步骤，已提交任务可在任务中心管理。'
                : `预计 ${plan.steps.reduce((n, s) => n + (s.count ?? 1), 0)} 次生成。${estimatePlan(plan.steps)}。不含文字请求，逐步确认，以本站实际扣费为准。`}
            </small>
          </div>
        )}
        {show &&
          plan.steps.map((step, i) => {
            const ids = outputs(step.id)
            const isImage = step.tool === 'image'
            const rows = videos.filter(
              (v) => belongsToProjectVideo(v, identity.owner, identity.project) && v.workbench?.stepId === step.id,
            )
            const done = isImage ? ids.length : rows.filter((v) => v.status === 'done' && v.outputVideoId).length
            const waiting = step.source && !plan.steps.find((s) => s.id === step.source)?.selected
            return (
              <article key={step.id}>
                <strong>
                  {i + 1}　
                  {isImage
                    ? step.reference
                      ? '参考图生成'
                      : '生成图片'
                    : step.reference?.assetId.startsWith('media:')
                      ? '参考视频生成'
                      : step.source || step.reference
                        ? '图生视频'
                        : '文生视频'}
                </strong>
                <small>
                  {done
                    ? ` · 已产出 ${done} 件`
                    : waiting
                      ? ' · 先选择上一步的图片'
                      : rows.some((v) => v.status === 'running' || v.status === 'queued')
                        ? ' · 视频生成中'
                        : ' · 待核对'}
                </small>
                {isImage ? (
                  <label>
                    {' '}
                    数量{' '}
                    <select
                      aria-label={`步骤 ${i + 1} 数量`}
                      disabled={busy || review}
                      value={step.count ?? 1}
                      onChange={(e) => edit(step.id, { count: Number(e.target.value) })}
                    >
                      {[1, 2, 3, 4].map((n) => (
                        <option key={n} value={n}>
                          {n} 张
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label>
                    {' '}
                    时长{' '}
                    <select
                      aria-label={`步骤 ${i + 1} 时长`}
                      disabled={busy || review}
                      value={step.seconds ?? ''}
                      onChange={(e) => edit(step.id, { seconds: Number(e.target.value) || undefined })}
                    >
                      <option value="">模型默认</option>
                      {Array.from({ length: 30 }, (_, n) => (
                        <option key={n} value={n + 1}>
                          {n + 1} 秒
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {!!done && <small> 再次执行将产生新请求</small>}
                {!isImage && (
                  <label>
                    {' '}
                    首帧来源{' '}
                    <select
                      aria-label={`步骤 ${i + 1} 首帧来源`}
                      disabled={busy || review}
                      value={step.source ?? ''}
                      onChange={(e) =>
                        edit(step.id, { source: e.target.value || undefined, reference: undefined })
                      }
                    >
                      <option value="">
                        {step.reference
                          ? step.reference.assetId.startsWith('media:')
                            ? '项目视频 · 多参考'
                            : '项目图片 · 首帧'
                          : '不引用，文生视频'}
                      </option>
                      {plan.steps.slice(0, i).map(
                        (earlier, index) =>
                          earlier.tool === 'image' && (
                            <option key={earlier.id} value={earlier.id}>
                              步骤 {index + 1} 的选图
                            </option>
                          ),
                      )}
                    </select>
                  </label>
                )}
                <PlanSources
                  identity={identity}
                  disabled={busy || review}
                  video={!isImage}
                  selected={step.reference}
                  choose={(reference) => edit(step.id, { reference, source: undefined })}
                />
                <textarea
                  aria-label={`步骤 ${i + 1} 提示词`}
                  rows={2}
                  disabled={busy || review}
                  value={step.prompt}
                  maxLength={4000}
                  onChange={(e) => edit(step.id, { prompt: e.target.value })}
                />
                {!busy && !review && (
                  <PromptAssistant
                    choice={choice}
                    prompt={step.prompt}
                    kind={isImage ? '图片' : '视频'}
                    limit={4000}
                    apply={(prompt) => edit(step.id, { prompt })}
                  />
                )}
                <div className="wb-tools">
                  {ids.map((id, n) => (
                    <button
                      key={id}
                      aria-label={`选择第 ${n + 1} 张`}
                      aria-pressed={step.selected === id}
                      onClick={() => edit(step.id, { selected: id })}
                    >
                      选择第 {n + 1} 张<Frame id={id} />
                    </button>
                  ))}
                  <button
                    disabled={busy || review || plan.steps.some((s) => s.source === step.id)}
                    aria-label={`移除步骤 ${i + 1}`}
                    onClick={() => setPlan({ ...plan, steps: plan.steps.filter((s) => s.id !== step.id) })}
                  >
                    移除步骤
                  </button>
                  <button
                    className="primary"
                    disabled={
                      busy ||
                      review ||
                      !!waiting ||
                      !step.prompt.trim() ||
                      !valid(step.prompt) ||
                      plan.paused ||
                      jobs.rows.some((j) => j.stepId === step.id) ||
                      rows.some((v) => ['running', 'queued'].includes(v.status))
                    }
                    onClick={() => run(step)}
                  >
                    核对{isImage ? '图片' : '视频'}参数
                  </button>
                </div>
              </article>
            )
          })}
        {show && !plan.paused && !review && !busy && siteGoal(plan.goal) &&
          plan.steps.map(s=>s.tool).join() === 'image,image,video' &&
          <SiteDelivery key={JSON.stringify([siteIds,plan.steps,choice?.accountId,choice?.model])}
            identity={identity} ids={siteIds} seconds={plan.steps[2].seconds ?? 5} goal={plan.goal}
            writeSite={writeSite} page={plan.page} valid={valid} choice={choice} change={page=>setPlan(p=>({...p,page}))}
            write={write && (html=>{dialog.current?.close();write(html)})} />}
        <div className="wb-tools">
          {(['image', 'video'] as const).map((tool) => (
            <button
              key={tool}
              disabled={busy || review || plan.steps.length >= 6 || !valid(goal) || goal.length > 4000}
              onClick={() => addStep(tool)}
            >
              添加{tool === 'image' ? '图片' : '视频'}步骤
            </button>
          ))}
          <small>最多 6 步，移除前先解除引用</small>
        </div>
        {plan.steps.length > 0 && (
          <button
            disabled={busy || review}
            onClick={() => {
              setPlan(empty)
              setGoal('')
            }}
          >
            清空计划，保留作品
          </button>
        )}
      </dialog>
    </>
  )
}
function Frame({ id }: { id: string }) {
  const [src, set] = useState('')
  useEffect(() => {
    let live = true
    void originalImage(id)
      .then((url) => {
        if (live) set(url)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [id])
  return src ? <img width={70} height={42} src={src} alt="计划产出" /> : null
}
