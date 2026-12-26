import { parseSteps, siteGoal } from './planning'

export function siteSteps(goal: string, raw: string) {
  const steps = parseSteps(raw)
  if (
    siteGoal(goal) &&
    (steps.map((s) => s.tool).join() !== 'image,image,video' ||
      steps.some((s) => (s.count ?? 1) !== 1) ||
      steps[2].source !== steps[0].id ||
      !steps[2].seconds)
  )
    throw Error()
  return steps
}

export function starter(goal: string) {
  const title = goal.match(/(?:为|给)([^，。]{1,28}?)(?:做|制作|设计|搭建)/)?.[1] || '当季精选'
  const tea = goal.includes('茶')
  return `<header>${title.replace(/[<>]/g, '')}</header>
<main>
<hero/>
<h1>${tea ? '春茶上新' : '新品上市'}</h1>
<p>${tea ? '山雾渐散，新芽舒展。让一杯春茶，留住这一季的清香。' : '从一张照片开始，看看这一季的新品。'}</p>
<section>
<product/>
<h2>${tea ? '从枝头到杯中' : '产品细节'}</h2>
<p>${tea ? '温杯，注水，等叶片慢慢展开。先闻香，再小口慢饮。' : '从轮廓到质感，近距离看看它的每一处细节。'}</p>
</section>
<h2>${tea ? '山间一瞬' : '新品短片'}</h2>
<film/>
</main>`
}

export function programmingRequest(goal: string) {
  return `根据目标编写官网首页和中文文案。仅输出 HTML 片段，无属性、无 Markdown、无脚本。必须按示例的标签结构，允许交换 section 与影片块，替换所有文案。hero、product、film 由本机替换为素材。每段纯文字 1 至 180 字，不用尖括号。示例如下
${starter(goal)}
目标：${goal}`
}

export { compileSite } from '../../../electron/workbench/media/site.mjs'
