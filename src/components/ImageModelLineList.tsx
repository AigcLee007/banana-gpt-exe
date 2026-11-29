import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { normalizeBananaModelId, type ImageModelPriceSize } from '../lib/bananaModels'
import type { CatalogScope } from '../lib/imageModelCatalog'
import { getImageModelFamilySummary, getImageModelPresentation } from '../lib/imageModelPresentation'
import ImageModelLineCard from './ImageModelLineCard'

interface Props {
  family: { id: string; label: string; lines: readonly { model: string; label: string }[] }
  imageSize: ImageModelPriceSize | undefined
  scope?: CatalogScope
  value?: string
  rememberedModel?: string
  onSelect?: (model: string) => void
}

export default function ImageModelLineList({ family, imageSize, scope = 'gallery', value = '', rememberedModel, onSelect }: Props) {
  const [detailModel, setDetailModel] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const backRef = useRef<HTMLButtonElement>(null)
  const scrollPosition = useRef(0)
  const lastDetail = useRef<string | null>(null)
  const detailLine = family.lines.find(line => line.model === detailModel)
  const info = detailLine && getImageModelPresentation(detailLine.model, imageSize, scope)
  const contexts = [...new Set(family.lines.map(line => getImageModelPresentation(line.model, imageSize, scope).priceContext).filter((value): value is string => Boolean(value)))]
  const fallbackTiers = contexts.filter(context => context !== `当前 ${imageSize}`).map(context => context.replace('当前 ', '')).join(' / ')
  const priceContext = contexts.length === 1 ? contexts[0].replace('当前 ', '计价规格：')
    : imageSize ? `计价：${imageSize}；不支持时按 ${fallbackTiers}` : '自动尺寸；专线按固定规格计价'

  useLayoutEffect(() => {
    if (detailLine) backRef.current?.focus({ preventScroll: true })
    else if (lastDetail.current && listRef.current) {
      listRef.current.scrollTop = scrollPosition.current
      listRef.current.querySelector<HTMLButtonElement>(`[data-line-details="${lastDetail.current}"]`)?.focus({ preventScroll: true })
      lastDetail.current = null
    }
  }, [detailLine?.model])

  const openDetails = (model: string) => {
    scrollPosition.current = listRef.current?.scrollTop ?? 0
    lastDetail.current = model
    setDetailModel(model)
  }
  const navigateLines = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-picker-item]'))
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (index < 0 || !buttons.length) return
    event.preventDefault()
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
    buttons[next]?.focus()
  }
  return <div className="imll" onKeyDown={event => {
    if (detailLine && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setDetailModel(null) }
  }}>
    {detailLine && info ? <>
      <div className="imll-detail-header"><button ref={backRef} type="button" data-return-lines onClick={() => setDetailModel(null)}>← 返回线路</button></div>
      <div className="imll-detail-page custom-scrollbar" data-line-detail-page={detailLine.model} tabIndex={0} role="region" aria-label={`${detailLine.label}详情内容`}>
        <div className="imll-detail-title"><strong>{detailLine.label}</strong><span className="imlc-price">{info.primaryPrice}</span></div>
        {info.secondaryPrice && <p className="imll-note">{info.secondaryPrice}</p>}
        <p className="imll-note">{getImageModelFamilySummary(family.lines.map(line => line.model))}</p>
        <dl className="imlc-details" aria-label={`${detailLine.label}详细信息`}>
          {info.details.map(row => <div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}
        </dl>
      </div>
    </> : <>
      <div className="imll-header">
        <div><strong>{family.label}</strong><span>价格</span></div>
        <p>{family.id === 'midjourney-v82' ? '按组计费 · 通常每组 4 张，以实际返回为准' : priceContext}</p>
      </div>
      <div ref={listRef} data-line-list role={onSelect ? 'radiogroup' : 'group'} aria-label={family.label + ' 线路'} onKeyDown={navigateLines}
        className="imll-list custom-scrollbar">
        {family.lines.map(line => <ImageModelLineCard key={line.model} model={line.model} label={line.label}
          imageSize={imageSize} scope={scope} selected={line.model === normalizeBananaModelId(value)}
          remembered={line.model === rememberedModel} onSelect={onSelect} onDetails={openDetails} />)}
      </div>
    </>}
  </div>
}
