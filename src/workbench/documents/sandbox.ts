import { readOffice, reject, DocumentError } from './office'
import type { SkillDocument } from '../runtime/contracts'

async function pdf(data:Uint8Array) {
  // Load the PDF.js worker code inside this disposable renderer, without a URL worker.
  // @ts-expect-error The worker entry does not export TypeScript declarations.
  await import('pdfjs-dist/build/pdf.worker.min.mjs')
  const { getDocument } = await import('pdfjs-dist')
  const { LocalMaps } = await import('./maps')
  const job = getDocument({data, CMapReaderFactory:LocalMaps, isEvalSupported:false, useWasm:false, useWorkerFetch:false,
    disableFontFace:true, stopAtErrors:true, maxImageSize:0})
  try {
    const doc = await job.promise
    if (doc.numPages > 100) reject('超过 100 页，请拆分后导入')
    if (await doc.getPermissions() || await doc.hasJSActions() || await doc.getAttachments() ||
        await doc.getJSActions()) reject('不支持加密、脚本或带有附件的 PDF')
    const out:string[] = []
    let size = 0
    for (let pageNo=1; pageNo<=doc.numPages; pageNo++) {
      const page = await doc.getPage(pageNo)
      if (await page.getJSActions() || (await page.getAnnotations()).some(a=>a.url || a.unsafeUrl || a.actions)) {
        reject('请去除 PDF 外部链接或活动内容')
      }
      const content = await page.getTextContent()
      const value = content.items.map(i=>'str' in i ? i.str + (i.hasEOL ? '\n' : '') : '').join('').trim()
      size += value.length
      if (size > 131072) reject('文字超限，请拆分文档')
      if (value) out.push('第 '+pageNo+' 页\n'+value.replace(/[\u2f00-\u2fd5]/g,c=>c.normalize('NFKC')))
      page.cleanup()
    }
    if (!out.length) reject('没有可提取的文字，扫描件请先进行 OCR')
    return out.join('\n\n')
  } catch (err) {
    if (err instanceof Error && err.name === 'PasswordException') reject('请先解除 PDF 密码保护')
    throw err
  } finally { await job.destroy() }
}

async function presentation(docs:SkillDocument[], cover?:string) {
  const {default:Pptx} = await import('pptxgenjs')
  const deck = new Pptx()
  deck.layout = 'LAYOUT_WIDE'
  deck.author = '艾特智绘'
  let picture
  if (cover) {
    const bin = Uint8Array.from(atob(cover),c=>c.charCodeAt(0))
    const view = new DataView(bin.buffer)
    if (view.getUint32(0)!==0x89504e47 || view.getUint32(16)>4096 || view.getUint32(20)>4096) reject('请使用边长不超过 4096 的 PNG')
    const img = await createImageBitmap(new Blob([bin]))
    const scale = Math.min(4.8/img.width,4.7/img.height)
    const w = img.width*scale, h = img.height*scale
    const canvas = document.createElement('canvas')
    canvas.width = img.width
    canvas.height = img.height
    canvas.getContext('2d')!.drawImage(img,0,0)
    img.close()
    picture = {data:canvas.toDataURL(),x:10.25-w/2,y:4.15-h/2,w,h}
  }
  let page = 0
  for (const doc of docs) {
    const lines = doc.text.split(/\r\n?|\n/).flatMap(line=>line.match(/.{1,22}/gu) || [''])
    for (let i=0;i<lines.length;i+=9) {
      if (++page > 100) reject('幻灯片超过 100 页，请减少资料')
      const slide = deck.addSlide()
      slide.background = {color:'F6F5FC'}
      const font = {fontFace:'Microsoft YaHei', margin:0}
      slide.addText('项目资料    /    '+String(page).padStart(2,'0'),{...font,x:0.8,y:0.4,w:10,h:0.35,fontSize:14,color:'6350CA'})
      slide.addText(doc.name,{...font,x:0.8,y:0.88,w:11.7,h:0.8,fontSize:30,bold:true,color:'282246',fit:'shrink'})
      slide.addText(lines.slice(i,i+9).join('\n'),{...font,x:0.8,y:1.95,w:page===1 && picture?6.7:11.7,h:4.85,
        fontSize:20,valign:'top',color:'292744',fit:'shrink'})
      if (page === 1 && picture) slide.addImage(picture)
    }
  }
  const bytes = new Uint8Array(await deck.write({outputType:'arraybuffer',compression:true}) as ArrayBuffer)
  if (bytes.length>12*1024*1024) reject('演示文稿过大，请缩小图片')
  let binary = ''
  for (let i=0;i<bytes.length;i+=16384) binary += String.fromCharCode(...bytes.subarray(i,i+16384))
  return btoa(binary)
}

type Job = {format:string; data?:string; docs:SkillDocument[]; cover?:string}
async function convert({format,data,docs,cover}:Job) {
  try {
    if (data) {
      const bytes = Uint8Array.from(atob(data),c=>c.charCodeAt(0))
      const text = format === 'pdf' ? await pdf(bytes) : readOffice(bytes,format)
      if (new TextEncoder().encode(text).length > 131072) reject('文字超过 128 KiB，请拆分后导入')
      return {text}
    }
    if (format === 'pptx') return {base64:await presentation(docs,cover)}
    for (const doc of docs) {
      const section = document.createElement('section')
      const title = document.createElement('h1')
      title.textContent = doc.name
      const p = document.createElement('p')
      p.textContent = doc.text
      section.append(title,p)
      document.body.append(section)
    }
    await document.fonts.ready
    if (document.body.scrollHeight > 90000) reject('排版超限，请拆分后导出')
    return {print:true}
  } catch (e) {
    return {error:e instanceof DocumentError ? e.message : '处理失败，请检查格式、内容和文件是否损坏'}
  }
}
Object.assign(globalThis,{convert})
