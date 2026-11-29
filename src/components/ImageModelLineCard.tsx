import type { ImageModelPriceSize } from '../lib/bananaModels'
import { getImageModelPresentation } from '../lib/imageModelPresentation'
import type { CatalogScope } from '../lib/imageModelCatalog'
import './imageModelLineCard.css'

interface Props {
  model: string
  label: string
  imageSize: ImageModelPriceSize | undefined
  scope?: CatalogScope
  selected?: boolean
  remembered?: boolean
  onSelect?: (model: string) => void
  onDetails: (model: string) => void
}

export default function ImageModelLineCard({ model, label, imageSize, scope = 'gallery', selected = false, remembered = false, onSelect, onDetails }: Props) {
  const info = getImageModelPresentation(model, imageSize, scope)
  const content = <>
    <span className="imlc-heading">
      <span className="imlc-name" data-line-name>
        {onSelect && <span aria-hidden="true" className="imlc-radio">{selected && <span />}</span>}
        <span>{label}</span>
        {remembered && !selected && <span className="imlc-remembered">上次使用</span>}
      </span>
      <span className="imlc-price">{info.primaryPrice}</span>
    </span>
    <span className="imlc-summary">{info.specification.value} · {info.referenceLabel.replace(/最多 (\d+) 张/, '最多$1张参考图')}</span>
    {info.secondaryPrice && <span className="imlc-secondary">{info.secondaryPrice}</span>}
  </>
  return <article className={'imlc' + (selected ? ' imlc-selected' : '')} data-image-line-card={model}>
    {onSelect ? <button type="button" role="radio" aria-checked={selected} data-picker-item data-line-model={model}
      className="imlc-select" onClick={() => onSelect(model)}>{content}</button> : <div className="imlc-select">{content}</div>}
    <button type="button" className="imlc-info" data-line-details={model} aria-label={`${label}：线路详情`}
      title="线路详情" onClick={() => onDetails(model)}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7v1" />
      </svg>
    </button>
  </article>
}
