export type Step = {
  id: string
  tool: 'image' | 'video'
  prompt: string
  source?: string
  selected?: string
  reference?: import('./PlanSources').Reference
  count?: number
  seconds?: number
}
export type Plan = { goal: string; steps: Step[]; paused?: boolean; page?: string }
export function siteGoal(goal: string) {
  return (
    /官网|网页|首页|网站/i.test(goal) && /主视觉/.test(goal) && /产品图/.test(goal) && /视频|短片/.test(goal)
  )
}
export function planningRequest(goal: string) {
  if (siteGoal(goal))
    return `只输出 JSON 数组，依次为主视觉图片、产品图片、宣传视频。前两项各含 tool:"image" 和 prompt，第三项含 tool:"video"、prompt、seconds 和 source:1。每项提示词独立完整。需求：${goal}`
  return `将需求拆为 1 至 6 个可执行创作步骤。只输出 JSON 数组。每项仅含 tool（image 或 video）、prompt（完整中文创作提示词），图片可含 count（1 至 4 的整数），视频可含 seconds（1 至 30 的整数）和 source（用作首帧的前序图片步骤序号，从 1 开始）。不得指定账户、费用、网络地址或自动执行。用户需求如下。\n${goal}`
}
export function parseSteps(raw: string): Step[] {
  const input = JSON.parse(
    raw
      .trim()
      .replace(/^\x60\x60\x60(?:json)?\s*/i, '')
      .replace(/\s*\x60\x60\x60$/, ''),
  )
  if (!Array.isArray(input) || input.length < 1 || input.length > 6) throw Error()
  const steps: Step[] = []
  for (const step of input) {
    if (
      !step ||
      !['image', 'video'].includes(step.tool) ||
      typeof step.prompt !== 'string' ||
      !step.prompt.trim() ||
      step.prompt.length > 4000 ||
      Object.keys(step).some((key) => !['tool', 'prompt', 'source', 'count', 'seconds'].includes(key))
    )
      throw Error()
    if (
      'count' in step &&
      (step.tool !== 'image' || !Number.isInteger(step.count) || step.count < 1 || step.count > 4)
    )
      throw Error()
    if (
      'seconds' in step &&
      (step.tool !== 'video' || !Number.isInteger(step.seconds) || step.seconds < 1 || step.seconds > 30)
    )
      throw Error()
    const source = steps[step.source - 1]
    if (
      step.source != null &&
      (step.tool !== 'video' || !Number.isInteger(step.source) || source?.tool !== 'image')
    )
      throw Error()
    steps.push({
      id: crypto.randomUUID(),
      tool: step.tool,
      prompt: step.prompt.trim(),
      source: source?.id,
      count: step.count,
      seconds: step.seconds,
    })
  }
  return steps
}
export function localPlan(goal: string): Plan {
  const motion = /视频|短片|镜头|动画|video/i.test(goal)
  const still = !motion || /图片|海报|插画|首帧|图生|照片|image/i.test(goal)
  const steps: Step[] = []
  const amount = goal.match(/(?<![\d.])([1-4一二两三四])\s*[张幅款]/)?.[1]
  const count = amount ? Number(amount) || '一二三四'.indexOf(amount.replace('两', '二')) + 1 : 1
  const duration = goal.match(/(?<![\d.])([1-9]|[12]\d|30|[一二三四五六七八九十])\s*(?:秒|s\b)/i)?.[1]
  const seconds = duration ? Number(duration) || '一二三四五六七八九十'.indexOf(duration) + 1 : undefined
  if (siteGoal(goal)) {
    const subject = goal.split(/[。！；]/)[0]
    const hero = crypto.randomUUID()
    return {
      goal,
      steps: [
        {
          id: hero,
          tool: 'image',
          count: 1,
          prompt: subject + '。官网主视觉，横幅全景，自然光，左侧预留排版空间，不含文字。',
        },
        {
          id: crypto.randomUUID(),
          tool: 'image',
          count: 1,
          prompt: subject + '。产品图，突出产品材质与细节，柔和自然光，干净背景。',
        },
        {
          id: crypto.randomUUID(),
          tool: 'video',
          source: hero,
          seconds: seconds ?? 5,
          prompt: subject + '。宣传短片，延续首帧色调，镜头缓慢推进，呈现产品细节。',
        },
      ],
    }
  }
  const parts = goal.split(/(?:[，,。；]\s*)?(?:然后|再用|再将|接着|再做|再生成|→)/).filter(Boolean)
  if (still)
    steps.push({ id: crypto.randomUUID(), tool: 'image', prompt: motion ? parts[0] || goal : goal, count })
  if (motion)
    steps.push({
      id: crypto.randomUUID(),
      tool: 'video',
      prompt:
        still && parts.length > 1
          ? '以所选图片为首帧，保持主体和构图一致，' + parts.slice(1).join('，')
          : goal,
      seconds,
      source: steps[0]?.id,
    })
  return { goal, steps }
}
