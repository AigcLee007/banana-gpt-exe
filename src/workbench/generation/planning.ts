export type Step = {id:string; tool:'image'|'video'; prompt:string; source?:string; selected?:string}
export type Plan = {goal:string; steps:Step[]}
export function planningRequest(goal:string) {
  return `将需求拆为 1 至 6 个可执行创作步骤。只输出 JSON 数组。每项仅含 tool（image 或 video）、prompt（完整中文创作提示词），视频可含 source（用作首帧的前序图片步骤序号，从 1 开始）。不得指定账户、费用、网络地址或自动执行。用户需求如下。\n${goal}`
}
export function parseSteps(raw:string): Step[] {
  const input = JSON.parse(raw.trim().replace(/^\x60\x60\x60(?:json)?\s*/i,'').replace(/\s*\x60\x60\x60$/,''))
  if (!Array.isArray(input) || input.length<1 || input.length>6) throw Error()
  const steps:Step[]=[]
  for (const step of input) {
    if (!step || !['image','video'].includes(step.tool) || typeof step.prompt !== 'string' ||
      !step.prompt.trim() || step.prompt.length>4000 || Object.keys(step).some(key=>!['tool','prompt','source'].includes(key))) throw Error()
    const source = steps[step.source-1]
    if (step.source != null && (step.tool !== 'video' || !Number.isInteger(step.source) || source?.tool !== 'image')) throw Error()
    steps.push({id:crypto.randomUUID(),tool:step.tool,prompt:step.prompt.trim(),source:source?.id})
  }
  return steps
}
export function localPlan(goal:string):Plan {
  const motion = /视频|短片|镜头|动画|video/i.test(goal)
  const still = !motion || /图片|海报|插画|首帧|图生|照片|image/i.test(goal)
  const steps:Step[]=[]
  if (still) steps.push({id:crypto.randomUUID(),tool:'image',prompt:goal})
  if (motion) steps.push({id:crypto.randomUUID(),tool:'video',prompt:goal,source:steps[0]?.id})
  return {goal,steps}
}
