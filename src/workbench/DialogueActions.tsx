import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'
import './dialogueActions.css'

export type CreateFromText = (mode: 'image' | 'video', prompt: string, image?: File) => void

type Props = {
  draft: string
  append: (text: string) => void
  create: CreateFromText
}

const textExtensions = '.txt,.md,.markdown,.csv,.tsv,.json,.yaml,.yml,.js,.jsx,.ts,.tsx,.css,.html,.py,.sql,.xml'
const imageTypes = ['image/png', 'image/jpeg', 'image/webp']

export function DraftActions({ draft, create }: Pick<Props, 'draft' | 'create'>) {
  return draft.trim() ? <>
    <button onClick={() => create('image', draft)}>草稿转图片</button>
    <button onClick={() => create('video', draft)}>草稿转视频</button>
  </> : null
}

export function DialogueActions({ draft, append, create }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [file, choose] = useState<File>()
  return <div className="ats-dialogue-actions">
    <input hidden type="file" aria-label="选择对话附件" ref={input} accept={[textExtensions, ...imageTypes].join(',')}
      onChange={event => {
        choose(event.target.files?.[0])
        event.target.value = ''
      }} />
    <button type="button" aria-label="添加附件" title="预览文本选段或将图片用于创作" onClick={() => input.current?.click()}><Icon name="plus" /></button>
    {file && <Attachment file={file} close={() => choose(undefined)} draft={draft} append={append} create={create} />}
  </div>
}

function Attachment({ file, close, draft, append, create }: Props & { file: File; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [error, fail] = useState('')
  const [text, showText] = useState('')
  const area = useRef<HTMLTextAreaElement>(null)
  const [excerpt, select] = useState('')
  const [url, showImage] = useState('')
  const [ready, setReady] = useState(false)
  useEffect(() => {
    dialog.current!.showModal()
    if (imageTypes.includes(file.type)) {
      if (file.size > 20 * 1024 * 1024) return fail('请选择不超过 20 MB 的图片。')
      const preview = URL.createObjectURL(file)
      showImage(preview)
      return () => URL.revokeObjectURL(preview)
    }
    if (!textExtensions.split(',').includes(file.name.slice(file.name.lastIndexOf('.')).toLowerCase())) {
      return fail('请选择文本、代码文件或 PNG、JPEG、WebP 图片。')
    }
    if (file.size > 1024 * 1024) return fail('请将文本文件缩小到 1 MB 以内再试。')
    void file.arrayBuffer().then(buffer => {
      const value = new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/\r\n?/g, '\n')
      if (value.includes('\0')) throw Error()
      if (!value.trim()) return fail('文件没有可用文字。')
      showText(value)
    }).catch(() => fail('无法读取，请选择 UTF-8 编码的文本文件。'))
  }, [file])
  function transfer(mode: 'image' | 'video') {
    close()
    create(mode, draft, file)
  }
  return <dialog className="ats-attachment" aria-label="附件预览" ref={dialog} onCancel={close}>
    <strong>{file.name}</strong>
    {error ? <p role="alert">{error}</p> : url ? <>
      <p>对话仅发送文字。可将图片和当前草稿带入创作页，确认后再生成。</p>
      <img src={url} alt="附件图片" onLoad={() => setReady(true)} onError={() => fail('图片无法打开，请更换文件。')} />
    </> : text ? <>
      <p>选中文字后加入草稿。草稿会在本机保存，发送前请检查敏感信息。</p>
      <textarea ref={area} aria-label="附件正文" readOnly value={text} rows={10} onSelect={event => {
        const { selectionStart, selectionEnd } = event.currentTarget
        select(text.slice(selectionStart, selectionEnd))
      }} />
    </> : <p role="status">正在读取…</p>}
    <footer>
      <button type="button" onClick={close}>取消</button>
      {text && <button type="button" onClick={() => {
        area.current?.focus()
        area.current?.select()
        select(text)
      }}>全选正文</button>}
      {text && <button type="button" disabled={!excerpt.trim()} onClick={() => {
        dialog.current?.close()
        close()
        append(excerpt)
      }}>加入选段到草稿</button>}
      {ready && !error && <>
        <button type="button" onClick={() => transfer('image')}>用作参考图</button>
        <button type="button" onClick={() => transfer('video')}>用作视频首帧</button>
      </>}
    </footer>
  </dialog>
}
