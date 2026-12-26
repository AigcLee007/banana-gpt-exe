import { useEffect, useRef, useState } from 'react'
import { withDesktopWork } from '../../lib/desktopWorkActivity'
import { sendTextInput } from '../../lib/nativeAgent'
import type { TextChoice } from '../TextChat'
import type { Identity } from './CreativePlan'
import { projectFile } from './PlanSources'
import { filmTimeline } from '../../../electron/workbench/media/site.mjs'
import { compileSite, starter, programmingRequest } from './site'
import './site.css'

export type WriteSite = (
  action: Extract<import('../runtime/contracts').LocalAction, { kind: 'site' }>,
) => Promise<{ failed: boolean; detail: string }>
type Props = {
  writeSite?: WriteSite
  identity: Identity
  ids: string[]
  seconds: number
  goal: string
  page?: string
  change: (page: string) => void
  choice?: TextChoice
  valid: (s: string) => boolean
  write?: (html: string) => void
}
async function originals(identity: Identity, ids: string[], signal: AbortSignal) {
  const { session, task, project } = identity
  const files: File[] = []
  for (let group = 0; !signal.aborted; group++) {
    const { items, more } = await window.workbench!.listProjectAssets(session, task, group)
    for (const item of items) {
      const i = ids.indexOf(item.storageId)
      if (i < 0 || item.projectId !== project || item.storage !== (i === 2 ? 'media' : 'images')) continue
      files[i] = await projectFile(identity, { group, assetId: item.assetId }, signal)
    }
    if (ids.every((_, i) => files[i])) break
    if (!more) throw Error()
  }
  if (signal.aborted || files.reduce((n, f) => n + f.size, 0) > 128 * 1024 * 1024) throw Error()
  return files
}
type Preview = { adjusted: boolean; html: string; src: string; names: string[]; files: File[] }
const widths = [1280, 390]
async function check(frame: HTMLIFrameElement, width: number, seconds: number) {
  const doc = frame.contentDocument!
  const video = doc.querySelector('video')!
  if (!video || doc.images.length !== 2) throw Error()
  await Promise.all(Array.from(doc.images, (img) => img.decode()))
  await video.play()
  try {
    if (seconds <= 6) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('片长或播放异常')), 12000)
        video.addEventListener(
          'ended',
          () => {
            clearTimeout(timer)
            resolve()
          },
          { once: true },
        )
      })
    } else await new Promise((resolve) => setTimeout(resolve, 350))
    if (!(
      video.currentTime > 0 &&
      (seconds > 6 || Math.abs(video.currentTime - seconds) < 0.1) &&
      video.videoWidth &&
      Math.abs(video.duration - seconds) < 0.1
    ))
      throw Error('片长或播放异常')
    if (
      doc.defaultView?.innerWidth !== width ||
      doc.documentElement.scrollWidth > doc.documentElement.clientWidth
    )
      throw Error('页面宽度异常')
    return (
      '通过 · 两图已解码 · ' +
      (seconds <= 6 ? '完整播放 ' : '试播 ') +
      video.duration.toFixed(3) +
      ' 秒短片 · 无横向溢出'
    )
  } finally {
    video.pause()
    video.currentTime = 0
  }
}

export function SiteDelivery(props: Props) {
  const { choice, goal, change, ids, identity, seconds, write, valid } = props
  const code = props.page ?? starter(goal)
  const [review, setReview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [receipt, notify] = useState('')
  const [error, warn] = useState('')
  const [preview, setPreview] = useState<Preview>()
  const [checks, report] = useState<Record<number, string>>({})
  const [mobile, toggle] = useState(false)
  const current = useRef<AbortController | null>(null)
  const urls = useRef<string[]>([])
  function clear() {
    current.current?.abort()
    urls.current.forEach((url) => URL.revokeObjectURL(url))
    urls.current = []
  }
  useEffect(() => () => clear(), [])
  function url(file: Blob) {
    const href = URL.createObjectURL(file)
    urls.current.push(href)
    return href
  }
  async function run(kind: 'model' | 'preview' | 'export' | 'site') {
    if (busy) return
    notify('')
    if (kind !== 'export' && kind !== 'site') {
      clear()
      setPreview(undefined)
      report({})
    }
    const abort = new AbortController()
    current.current = abort
    const { signal } = abort
    setBusy(true)
    warn('')
    setReview(false)
    try {
      await withDesktopWork(async () => {
        if (kind === 'model' && choice) {
          const result = await sendTextInput(
            choice.accountId,
            choice.model,
            [{ role: 'user', content: programmingRequest(goal) }],
            signal,
            () => {},
          )
          const next = result.text
            .trim()
            .replace(/^```(?:html)?\s*/i, '')
            .replace(/\s*```$/, '')
          if (next.length > 3000 || !valid(next)) throw Error()
          compileSite(next, ['hero.png', 'product.png', 'film.mp4'])
          if (!signal.aborted) change(next)
          return
        }
        const files = await originals(identity, ids, signal)
        if (signal.aborted) return
        let adjusted = false
        if (files[2].type === 'video/mp4') {
          const input = new Uint8Array(await files[2].arrayBuffer())
          const timeline = filmTimeline(input, seconds)
          if (timeline !== input) {
            adjusted = true
            files[2] = new File([new Uint8Array(timeline)], 'film.mp4', { type: 'video/mp4' })
          }
        }
        if (signal.aborted) return
        const names = files.map(
          (file, i) => ['hero', 'product', 'film'][i] + '.' + file.type.split('/')[1].split(';')[0],
        )
        const html = compileSite(code, names)
        if ((kind === 'export' || kind === 'site') && preview) {
          const { zipSync, strToU8 } = await import('fflate')
          const entries: Record<string, Uint8Array> = {
            'index.html': strToU8(html),
            'checks.json': strToU8(JSON.stringify(checks, null, 2)),
          }
          for (const [i, file] of files.entries()) {
            const bytes = new Uint8Array(await file.arrayBuffer())
            const previous = new Uint8Array(await preview.files[i].arrayBuffer())
            if (
              html !== preview.html ||
              bytes.length !== previous.length ||
              bytes.some((value, k) => value !== previous[k])
            )
              throw Error()
            entries[names[i]] = bytes
          }
          if (signal.aborted) return
          if (kind === 'site') {
            if (!props.writeSite) throw Error()
            const assets = await Promise.all(
              names.map(async (name, i) => {
                const hash = await crypto.subtle.digest('SHA-256', new Uint8Array(entries[name]))
                return {
                  id: ids[i],
                  digest: Array.from(new Uint8Array(hash), (x) => x.toString(16).padStart(2, '0')).join(''),
                }
              }),
            )
            if (signal.aborted) return
            const result = await props.writeSite({ kind: 'site', code, seconds, assets })
            if (!signal.aborted) notify(result.detail)
            return
          }
          const a = document.createElement('a')
          a.href = url(
            new Blob([new Uint8Array(zipSync(entries, { level: 0 }))], { type: 'application/zip' }),
          )
          a.download = 'homepage.zip'
          a.click()
          const href = a.href
          setTimeout(() => URL.revokeObjectURL(href), 30000)
          return
        }
        setPreview({ adjusted, html, names, files, src: compileSite(code, files.map(url), true) })
      })
    } catch {
      if (!signal.aborted)
        warn(
          kind === 'model'
            ? '首页编写失败或标签不合要求，请核对本站用量。'
            : '请检查首页标签、项目素材绑定与原件，合计不能超过 128 MiB。若素材改变，请重新检查。',
        )
    } finally {
      if (!signal.aborted) setBusy(false)
    }
  }
  const passed = widths.every((w) => checks[w]?.startsWith('通过'))
  return (
    <article className="wb-site">
      <strong>首页编程与浏览器检查</strong>
      <p>
        依次使用主视觉、产品图与 {seconds}{' '}
        秒短片。多份图片请先点选，视频使用本步骤最近完成的作品。仅本地预览。
      </p>
      <textarea
        aria-label="首页代码"
        rows={8}
        maxLength={3000}
        disabled={busy || review}
        value={code}
        onChange={(e) => {
          clear()
          setPreview(undefined)
          change(e.target.value)
        }}
      />
      <div className="wb-tools">
        {review && choice ? (
          <>
            <span>
              {choice.label} · {choice.mask} · 发送目标并替换代码，按本站计费
            </span>
            <button onClick={() => run('model')}>确认编写首页</button>
            <button onClick={() => setReview(false)}>取消</button>
          </>
        ) : (
          <>
            <button disabled={busy || !choice || !valid(goal)} onClick={() => setReview(true)}>
              让模型编写首页
            </button>
            <button
              disabled={busy}
              onClick={() => {
                clear()
                setPreview(undefined)
                change(starter(goal))
              }}
            >
              恢复示例代码
            </button>
            <button
              disabled={busy || !valid(code) || ids.some((id) => !id) || new Set(ids).size !== 3}
              onClick={() => run('preview')}
            >
              接入素材并检查双视口
            </button>
          </>
        )}
      </div>
      {busy && <p>正在处理…</p>}
      {error && <p role="alert">{error}</p>}
      {preview && (
        <>
          <div className="wb-tools">
            {widths.map((w, i) => (
              <button key={w} aria-pressed={mobile === !!i} onClick={() => toggle(!!i)}>
                {i ? '手机' : '桌面'} {w}px
              </button>
            ))}
          </div>
          {preview.adjusted && <p>原片略长，网页副本已调整 MP4 播放时间线至 {seconds} 秒，项目原片不变。</p>}
          {widths.map((w, i) => (
            <div key={w}>
              <p role="status">
                {w}px · {checks[w] ?? '正在检查…'}
              </p>
              <div className="wb-viewport" aria-hidden={mobile !== !!i}>
                <iframe
                  title={'首页 ' + w}
                  sandbox="allow-same-origin"
                  width={w}
                  height={i ? 844 : 800}
                  srcDoc={preview.src}
                  onLoad={async (e) => {
                    const frame = e.currentTarget
                    if (!frame.contentDocument?.querySelector('video')) return
                    const stop = setTimeout(() => {
                      if (frame.isConnected) report((prev) => ({ ...prev, [w]: '检查超时，请重试' }))
                    }, 15000)
                    try {
                      const result = await check(frame, w, seconds)
                      if (frame.isConnected) report((prev) => ({ ...prev, [w]: result }))
                    } catch (err) {
                      if (frame.isConnected)
                        report((prev) => ({
                          ...prev,
                          [w]:
                            err instanceof Error && ['片长或播放异常', '页面宽度异常'].includes(err.message)
                              ? err.message
                              : '请核对媒体解码与播放权限',
                        }))
                    } finally {
                      clearTimeout(stop)
                    }
                  }}
                />
              </div>
            </div>
          ))}
          {passed && (
            <>
              <details>
                <summary>查看 index.html 和资源路径</summary>
                <pre>{preview.html}</pre>
              </details>
              <div className="wb-tools">
                <button disabled={busy} onClick={() => run('export')}>
                  导出首页与素材 ZIP
                </button>
                {props.writeSite && (
                  <button disabled={busy} onClick={() => run('site')}>
                    将首页和三份素材写入项目
                  </button>
                )}
                {write && (
                  <button disabled={busy} onClick={() => write(preview.html)}>
                    申请在项目新建 index.html
                  </button>
                )}
              </div>
              <p>
                {receipt && <strong role="status">{receipt}</strong>}解压后打开
                index.html。单独新建首页时，请将压缩包中的 {preview.names.join('、')} 放在首页同目录。
              </p>
            </>
          )}
        </>
      )}
    </article>
  )
}
