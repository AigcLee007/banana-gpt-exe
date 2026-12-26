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

// Only compile the reviewed static subset. Never inject model markup into a document.
export function compileSite(code: string, sources: string[], preview = false) {
  const tags: string[] = []
  let title = ''
  const body = code
    .trim()
    .split(/>\s*(?=<)/)
    .map((part, i, all) => {
      const line = part + (i === all.length - 1 ? '' : '>')
      const block = line.match(/^<(header|h1|h2|p)>([^<>]{1,180})<\/\1>$/u)
      if (block && block[2].trim()) {
        tags.push(block[1])
        const text = block[2].replace(/&/g, '&amp;')
        if (block[1] === 'header') title = text
        return '<' + block[1] + '>' + text + '</' + block[1] + '>'
      }
      if (['<main>', '</main>', '<section>', '</section>'].includes(line)) {
        tags.push(line.slice(1, -1))
        return line
      }
      const index = ['<hero/>', '<product/>', '<film/>'].indexOf(line)
      if (index < 0) throw Error('请按示例检查标签、文字长度及属性')
      tags.push(String(index))
      const src = sources[index]
      if (!/^(?:blob:[^"<>\s]+|(?:hero|product|film)\.[a-z0-9]+)$/.test(src)) throw Error('素材路径无效')
      return index === 2
        ? '<video controls muted playsinline preload="auto" src="' + src + '"></video>'
        : '<img alt="' + (index ? '产品图' : '主视觉') + '" src="' + src + '">'
    })
    .join('\n')
  const product = 'section 1 h2 p /section',
    film = 'h2 2'
  if (
    ![product + ' ' + film, film + ' ' + product].some(
      (parts) => tags.join(' ') === 'header main 0 h1 p ' + parts + ' /main',
    )
  )
    throw Error('请保留标题、主视觉、产品和影片区块')
  const source = preview ? 'blob:' : "'self'"
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src ${source}; media-src ${source}; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><style>
body{background:#faf8ef;color:#193e32;margin:0 auto;width:90%;max-width:1200px;font:18px/1.8 Georgia,"Songti SC",serif;overflow-wrap:anywhere}
header{padding:24px 0;font-size:22px;letter-spacing:.16em;border-bottom:1px solid #bac6af;margin-bottom:22px}
img,video{display:block;width:100%;max-height:68vh;object-fit:contain;background:#142b22}
main>img{object-fit:cover;aspect-ratio:2.25}h1,h2{font-weight:500;line-height:1.25;margin:36px 0 12px}h1{font-size:clamp(38px,6vw,84px)}h2{font-size:clamp(26px,4vw,46px)}
p{max-width:38em;margin:0 0 36px}section{padding:5%;background:#e7ecde;display:flow-root;margin:48px 0}
section img{float:left;width:48%;margin-right:6%}video{margin:24px 0 64px}
@media(max-width:640px){section img{float:none;width:100%}main>img{aspect-ratio:1.25}body{font-size:16px}}
</style></head><body>${body}</body></html>`
}
