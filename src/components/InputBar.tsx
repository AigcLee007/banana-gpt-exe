import { canUseImageAccount } from '../lib/nativeImage'
import { canUseAgentAccount } from '../lib/nativeAgent'
import { AGENT_TEXT_MODELS, type AgentTextModel } from '../lib/bananaModels'
import { useRef, useEffect, useCallback, useState, useMemo, useLayoutEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useStore, submitTask, submitAgentMessage, stopAgentResponse, addImageFromFile, createInputImageFromFile, deleteImageIfUnreferenced, updateTaskInStore, removeMultipleTasks, getCachedImage, ensureImageCached, getActiveAgentRounds } from '../store'
import { DEFAULT_PARAMS } from '../types'
import { getActiveApiProfile, normalizeAgentImageModel, normalizeSettings } from '../lib/apiProfiles'
import { DEFAULT_FAL_IMAGE_SIZE, getChangedParams, getOutputImageLimitForSettings, normalizeParamsForSettings } from '../lib/paramCompatibility'
import { GEMINI_ASPECT_RATIOS, GEMINI_IMAGE_SIZES, getGeminiOutputPixels, normalizeGeminiAspectRatio, normalizeGeminiImageSize, type GeminiAspectRatio, type GeminiImageSize } from '../lib/geminiImageSizing'
import { getAtImageQuery, getImageMentionLabel, getPromptIndexFromVisibleIndex, getPromptMentionParts, getSelectedImageMentionLabel, getSelectedTextMentionLabel, imageMentionMatches, insertImageMentionAtVisibleRange, insertTextMentionAtVisibleRange, isCursorInSelectedImageMention, stripImageMentionMarkers } from '../lib/promptImageMentions'
import { getImageSizeTier, normalize4KImageSize, normalizeImageSize } from '../lib/size'
import { createMaskPreviewDataUrl, dataUrlToBlob, toApiInputImageDataUrl } from '../lib/canvasImage'
import { canCompressReferenceSource, compressReferenceImage } from '../lib/referenceImageCompression'
import CompressReferenceImagesButton from './CompressReferenceImagesButton'
import { dismissAllTooltips } from '../lib/tooltipDismiss'
import { getSafeBoundingClientRect } from '../lib/domRect'
import { collectAgentRoundOutputImageSlots } from '../lib/agentImageReferences'
import { DEFAULT_GALLERY_MODEL, getActiveBananaModelForMode, getBananaDesktopParamGridColumnsForMode, getBananaModelCreditLabel, getBananaModelRoute, getBananaQualityOptions, getBananaSupportedSizeTiers, isNanoBanana3Model, normalizeBananaModelId, usesGeminiImageParams } from '../lib/bananaModels'
import { getSeedream55Size, getSeedream55LineSizeSelection, isSeedream55FamilyModel, isSeedream55VisionaryModel, SEEDREAM_55_RATIOS, SEEDREAM_55_SIZES, SEEDREAM_55_VISIONARY_SIZES, type Seedream55Size } from '../lib/seedream55'
import { useHintTooltip } from '../hooks/useHintTooltip'
import { downloadImageIds, formatExportFileTime } from '../lib/downloadImages'
import { getInputBarClearance, INPUT_BAR_LAYOUT_EVENT } from '../lib/inputBarLayout'
import { getInputBarExpandFocusTarget, getInputBarPresentation, INPUT_BAR_EXPAND_EVENT } from '../lib/inputBarPresentation'
import { filterGalleryTasks, toggleVisibleGallerySelection } from '../lib/galleryPresentation'
import Select from './Select'
import { Checkbox } from './Checkbox'
import ImageModelPicker from './ImageModelPicker'
import AgentInputOptions from './AgentInputOptions'
import { pickStudioAssets } from '../lib/portalAssets'
import { getAgentEnterSubmit } from '../lib/workspacePreferences'
import { getImageGenerationModel, isVectorOrAnimatedFormat } from '../lib/imageModels'
import ImageOutputOptions from './ImageOutputOptions'
import SizePickerModal from './SizePickerModal'
import ViewportTooltip from './ViewportTooltip'
import { ChevronDownIcon, CloseIcon } from './icons'
import { getImageReferenceLimit, getMidjourneyRatios, isMidjourneyModel } from '../lib/midjourneyModels'
import { getMidjourneyVersionOptions, isFixedMidjourneyVersion, midjourneyVersionSelection } from '../lib/midjourneyVersions'


function getMentionTagTextLength(el: Element) {
  return el.textContent?.length ?? 0
}

function getNodeVisibleTextLength(node: Node): number {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent?.length ?? 0
  if (node instanceof HTMLElement && node.classList.contains('mention-tag')) {
    return getMentionTagTextLength(node)
  }
  return Array.from(node.childNodes).reduce((sum, child) => sum + getNodeVisibleTextLength(child), 0)
}

function getVisibleOffsetBeforeNode(root: HTMLElement, target: Node): number {
  let offset = 0
  let found = false

  const walk = (node: Node) => {
    if (found) return
    if (node === target) {
      found = true
      return
    }
    if (node.nodeType === Node.TEXT_NODE) {
      offset += node.textContent?.length ?? 0
      return
    }
    if (node instanceof HTMLElement && node.classList.contains('mention-tag')) {
      offset += getMentionTagTextLength(node)
      return
    }
    node.childNodes.forEach(walk)
  }

  root.childNodes.forEach(walk)
  return offset
}

function getMentionTagForBoundary(root: HTMLElement, container: Node) {
  const el = container.nodeType === Node.ELEMENT_NODE
    ? container as Element
    : container.parentElement
  const tag = el?.closest('.mention-tag')
  return tag && root.contains(tag) ? tag : null
}

function getBoundaryOffsetInMention(tag: Element, container: Node, offset: number) {
  try {
    const range = document.createRange()
    range.selectNodeContents(tag)
    range.setEnd(container, offset)
    return range.toString().length
  } catch {
    return getMentionTagTextLength(tag)
  }
}

function getContentEditableBoundaryOffset(
  root: HTMLElement,
  container: Node,
  offset: number,
  edge: 'start' | 'end',
  collapsed: boolean,
) {
  if (container === root) {
    let visibleOffset = 0
    for (const child of Array.from(root.childNodes).slice(0, offset)) {
      visibleOffset += getNodeVisibleTextLength(child)
    }
    return visibleOffset
  }

  if (!root.contains(container)) {
    // 处理选区边界在输入框外部的情况（如 Ctrl+A）
    const position = root.compareDocumentPosition(container)
    if (position & Node.DOCUMENT_POSITION_PRECEDING) return 0
    if (position & Node.DOCUMENT_POSITION_FOLLOWING) return root.textContent?.length ?? 0

    // 如果是父容器，根据偏移量判断是在输入框前还是后
    if (container.contains(root)) {
      const children = Array.from(container.childNodes)
      const rootIndex = children.indexOf(root as any)
      return offset <= rootIndex ? 0 : root.textContent?.length ?? 0
    }
    return edge === 'start' ? 0 : root.textContent?.length ?? 0
  }

  const mentionTag = getMentionTagForBoundary(root, container)
  if (mentionTag) {
    const mentionStart = getVisibleOffsetBeforeNode(root, mentionTag)
    const mentionLength = getMentionTagTextLength(mentionTag)
    if (!collapsed) return edge === 'start' ? mentionStart : mentionStart + mentionLength
    const mentionOffset = getBoundaryOffsetInMention(mentionTag, container, offset)
    return mentionStart + (mentionOffset < mentionLength / 2 ? 0 : mentionLength)
  }

  if (container.nodeType === Node.TEXT_NODE) {
    return getVisibleOffsetBeforeNode(root, container) + offset
  }

  const element = container.nodeType === Node.ELEMENT_NODE ? container as Element : null
  if (element) {
    let visibleOffset = element === root ? 0 : getVisibleOffsetBeforeNode(root, element)
    for (const child of Array.from(element.childNodes).slice(0, offset)) {
      visibleOffset += getNodeVisibleTextLength(child)
    }
    return visibleOffset
  }

  return root.textContent?.length ?? 0
}

/** 获取 contentEditable 中光标的纯文本偏移量 */
function getContentEditableCursor(el: HTMLElement): number {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) return el.textContent?.length ?? 0
  try {
    const range = sel.getRangeAt(0)
    if (!el.contains(range.startContainer)) return el.textContent?.length ?? 0
    return getContentEditableBoundaryOffset(el, range.startContainer, range.startOffset, 'start', range.collapsed)
  } catch {
    return el.textContent?.length ?? 0
  }
}

function getContentEditableSelection(el: HTMLElement): { start: number; end: number } {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) {
    const end = el.textContent?.length ?? 0
    return { start: end, end }
  }
  try {
    const range = sel.getRangeAt(0)
    const start = getContentEditableBoundaryOffset(el, range.startContainer, range.startOffset, 'start', range.collapsed)
    const end = range.collapsed
      ? start
      : getContentEditableBoundaryOffset(el, range.endContainer, range.endOffset, 'end', false)
    return { start, end }
  } catch {
    const end = el.textContent?.length ?? 0
    return { start: end, end }
  }
}

function getContentEditablePlainText(el: HTMLElement): string {
  let text = ''
  const appendNodeText = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      text += node.textContent ?? ''
      return
    }
    if (node instanceof HTMLElement && node.classList.contains('mention-tag')) {
      text += node.dataset.mentionText ?? node.textContent ?? ''
      return
    }
    node.childNodes.forEach(appendNodeText)
  }
  el.childNodes.forEach(appendNodeText)
  return text.replace(/\r\n?/g, '\n')
}

function escapeHtml(text: string) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function getMentionTagHtml(text: string) {
  return `<span contenteditable="false" class="mention-tag" data-mention-text="${escapeHtml(getSelectedTextMentionLabel(text))}">${escapeHtml(text)}</span>`
}

function syncMentionTagSelection(el: HTMLElement) {
  const tags = el.querySelectorAll<HTMLElement>('.mention-tag')
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) {
    tags.forEach((tag) => tag.classList.remove('selected'))
    return
  }

  const range = sel.getRangeAt(0)
  if (range.collapsed) {
    tags.forEach((tag) => tag.classList.remove('selected'))
    return
  }

  tags.forEach((tag) => {
    let isSelected = false
    try {
      isSelected = range.intersectsNode(tag)
    } catch {
      isSelected = false
    }
    tag.classList.toggle('selected', isSelected)
  })
}

/** 在 contentEditable 中设置光标到指定纯文本偏移量 */
function setContentEditableCursor(el: HTMLElement, offset: number) {
  const sel = window.getSelection()
  if (!sel) return
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let remaining = offset
  let node: Text | null = null
  while (walker.nextNode()) {
    node = walker.currentNode as Text
    const mentionTag = node.parentElement?.closest('.mention-tag')
    if (mentionTag) {
      if (remaining <= node.length) {
        const range = document.createRange()
        if (remaining < node.length / 2) {
          range.setStartBefore(mentionTag)
        } else {
          range.setStartAfter(mentionTag)
        }
        range.collapse(true)
        sel.removeAllRanges()
        sel.addRange(range)
        return
      }
      remaining -= node.length
      continue
    }
    if (remaining <= node.length) {
      const range = document.createRange()
      range.setStart(node, remaining)
      range.collapse(true)
      sel.removeAllRanges()
      sel.addRange(range)
      return
    }
    remaining -= node.length
  }
  // 如果偏移超出，放到末尾
  if (node) {
    const range = document.createRange()
    range.setStart(node, node.length)
    range.collapse(true)
    sel.removeAllRanges()
    sel.addRange(range)
  }
}

function setContentEditableSelection(el: HTMLElement, start: number, end: number) {
  const sel = window.getSelection()
  if (!sel) return

  type Boundary =
    | { type: 'offset'; node: Node; offset: number }
    | { type: 'before'; element: Element }
    | { type: 'after'; element: Element }

  const findBoundary = (targetOffset: number, edge: 'start' | 'end'): Boundary => {
    let remaining = targetOffset
    let lastBoundary: Boundary = { type: 'offset', node: el, offset: 0 }

    const walk = (current: Node): Boundary | null => {
      if (current.nodeType === Node.TEXT_NODE) {
        const node = current as Text
        lastBoundary = { type: 'offset', node, offset: node.length }
        if (remaining <= node.length) return { type: 'offset', node, offset: remaining }
        remaining -= node.length
        return null
      }

      if (current instanceof HTMLElement && current.classList.contains('mention-tag')) {
        const length = getMentionTagTextLength(current)
        if (remaining <= 0) return { type: 'before', element: current }
        if (remaining < length) return edge === 'start' ? { type: 'before', element: current } : { type: 'after', element: current }
        if (remaining === length) return { type: 'after', element: current }
        remaining -= length
        return null
      }

      for (const child of Array.from(current.childNodes)) {
        const boundary = walk(child)
        if (boundary) return boundary
      }
      return null
    }

    return walk(el) ?? lastBoundary
  }

  const applyBoundary = (range: Range, boundary: Boundary, target: 'start' | 'end') => {
    if (boundary.type === 'before') {
      target === 'start' ? range.setStartBefore(boundary.element) : range.setEndBefore(boundary.element)
      return
    }
    if (boundary.type === 'after') {
      target === 'start' ? range.setStartAfter(boundary.element) : range.setEndAfter(boundary.element)
      return
    }
    target === 'start' ? range.setStart(boundary.node, boundary.offset) : range.setEnd(boundary.node, boundary.offset)
  }

  const startBoundary = findBoundary(start, 'start')
  const endBoundary = findBoundary(end, 'end')
  const range = document.createRange()
  applyBoundary(range, startBoundary, 'start')
  applyBoundary(range, endBoundary, 'end')
  sel.removeAllRanges()
  sel.addRange(range)
}

/** 通用悬浮气泡提示 */
function ButtonTooltip({ visible, text }: { visible: boolean; text: ReactNode }) {
  if (!visible) return null

  return (
    <ViewportTooltip visible className="z-10 whitespace-nowrap">
      {text}
    </ViewportTooltip>
  )
}

/** API 支持的最大参考图数量 */

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(window.innerWidth < 640)
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 640)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return isMobile
}

type AtImageOption =
  | { type: 'input'; key: string; label: string; imageId: string; dataUrl: string; imageIndex: number }
  | { type: 'agent-output'; key: string; label: string; imageId: string; insertText: string }

function agentImageMentionMatches(query: string, label: string) {
  const normalized = query.trim().toLowerCase()
  if (!normalized) return true
  const normalizedLabel = label.toLowerCase()
  return normalizedLabel.includes(normalized) || normalizedLabel.replace(/^@/, '').includes(normalized)
}

function AtImageOptionThumb({ option }: { option: AtImageOption }) {
  const [src, setSrc] = useState(option.type === 'input' ? option.dataUrl : getCachedImage(option.imageId) || '')

  useEffect(() => {
    if (option.type === 'input') {
      setSrc(option.dataUrl)
      return
    }

    let cancelled = false
    setSrc(getCachedImage(option.imageId) || '')
    ensureImageCached(option.imageId).then((url) => {
      if (!cancelled && url) setSrc(url)
    })
    return () => {
      cancelled = true
    }
  }, [option])

  return (
    <span className="h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-gray-200/70 bg-gray-100 dark:border-white/[0.08] dark:bg-white/[0.04]">
      {src && <img src={src} className="h-full w-full object-cover" alt="" />}
    </span>
  )
}

export default function InputBar() {
  const portalManaged = Boolean(window.__AAP__?.baseUrl)
  const prompt = useStore((s) => s.prompt)
  const appMode = useStore((s) => s.appMode)
  const setPrompt = useStore((s) => s.setPrompt)
  const inputImages = useStore((s) => s.inputImages)
  const addInputImage = useStore((s) => s.addInputImage)
  const replaceInputImage = useStore((s) => s.replaceInputImage)
  const removeInputImage = useStore((s) => s.removeInputImage)
  const clearInputImages = useStore((s) => s.clearInputImages)
  const params = useStore((s) => s.params)
  const setParams = useStore((s) => s.setParams)
  const settings = useStore((s) => s.settings)
  const setSettings = useStore((s) => s.setSettings)
  const reusedTaskApiProfileId = useStore((s) => s.reusedTaskApiProfileId)
  const setShowSettings = useStore((s) => s.setShowSettings)
  const setLightboxImageId = useStore((s) => s.setLightboxImageId)
  const showToast = useStore((s) => s.showToast)
  const setConfirmDialog = useStore((s) => s.setConfirmDialog)
  const storedSelectedTaskIds = useStore((s) => s.selectedTaskIds)
  const setSelectedTaskIds = useStore((s) => s.setSelectedTaskIds)
  const clearSelection = useStore((s) => s.clearSelection)
  const tasks = useStore((s) => s.tasks)
  const agentConversations = useStore((s) => s.agentConversations)
  const activeAgentConversationId = useStore((s) => s.activeAgentConversationId)
  const filterStatus = useStore((s) => s.filterStatus)
  const filterFavorite = useStore((s) => s.filterFavorite)
  const galleryFilters = useStore((s) => s.galleryFilters)
  const searchQuery = useStore((s) => s.searchQuery)

  const filteredTasks = useMemo(() => filterGalleryTasks(tasks, searchQuery, filterStatus, filterFavorite, galleryFilters), [tasks, searchQuery, filterStatus, filterFavorite, galleryFilters])
  const selectedTaskIds = useMemo(() => filteredTasks.filter(task => storedSelectedTaskIds.includes(task.id)).map(task => task.id), [filteredTasks, storedSelectedTaskIds])
  const allVisibleSelected = filteredTasks.length > 0 && filteredTasks.every((task) => selectedTaskIds.includes(task.id))
  const selectedImageCount = tasks.filter((task) => selectedTaskIds.includes(task.id)).reduce((count, task) => count + task.outputImages.length, 0)

  const handleSelectAllToggle = useCallback(() => {
    setSelectedTaskIds(toggleVisibleGallerySelection(selectedTaskIds, filteredTasks.map((task) => task.id)))
  }, [selectedTaskIds, filteredTasks, setSelectedTaskIds])

  const handleToggleFavorite = useCallback(() => {
    const selectedTasks = tasks.filter((t) => selectedTaskIds.includes(t.id))
    const allFavorite = selectedTasks.length > 0 && selectedTasks.every((t) => t.isFavorite)
    const newFavoriteState = !allFavorite
    setConfirmDialog({
      title: newFavoriteState ? '批量收藏' : '批量取消收藏',
      message: newFavoriteState
        ? `确定要收藏选中的 ${selectedTaskIds.length} 条记录吗？`
        : `确定要取消收藏选中的 ${selectedTaskIds.length} 条记录吗？`,
      confirmText: newFavoriteState ? '确认收藏' : '确认取消',
      action: () => {
        selectedTaskIds.forEach((id) => {
          updateTaskInStore(id, { isFavorite: newFavoriteState })
        })
        clearSelection()
      },
    })
  }, [tasks, selectedTaskIds, clearSelection, setConfirmDialog])

  const handleDeleteSelected = useCallback(() => {
    setConfirmDialog({
      title: '批量删除',
      message: `确定要删除选中的 ${selectedTaskIds.length} 条记录吗？`,
      action: () => {
        removeMultipleTasks(selectedTaskIds)
      },
    })
  }, [selectedTaskIds, setConfirmDialog])

  const handleDownloadSelected = useCallback(async () => {
    const selectedTasks = tasks.filter((t) => selectedTaskIds.includes(t.id))
    const imageIds = selectedTasks.flatMap(t => t.outputImages || [])
    if (imageIds.length === 0) {
      showToast('选中的记录没有图片', 'info')
      return
    }

    try {
      const timeStr = formatExportFileTime(new Date())
      const { successCount, failCount } = await downloadImageIds(imageIds, `batch-${timeStr}`)

      if (successCount === 0) {
        showToast('下载失败', 'error')
      } else if (failCount > 0) {
        showToast(`部分下载失败：成功 ${successCount}，失败 ${failCount}`, 'error')
      } else {
        showToast(successCount > 1 ? `下载成功：${successCount} 张图片` : '下载成功', 'success')
      }
    } catch (err) {
      console.error(err)
      showToast('下载失败', 'error')
    }
    clearSelection()
  }, [tasks, selectedTaskIds, showToast, clearSelection])

  const maskDraft = useStore((s) => s.maskDraft)
  const clearMaskDraft = useStore((s) => s.clearMaskDraft)
  const setMaskEditorImageId = useStore((s) => s.setMaskEditorImageId)
  const moveInputImage = useStore((s) => s.moveInputImage)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const cameraInputRef = useRef<HTMLInputElement>(null)
  const replaceFileInputRef = useRef<HTMLInputElement>(null)
  const textareaRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<HTMLDivElement>(null)
  const inputBarRef = useRef<HTMLDivElement>(null)
  const expandButtonRef = useRef<HTMLButtonElement>(null)
  const collapseButtonRef = useRef<HTMLButtonElement>(null)
  const mobileCollapseButtonRef = useRef<HTMLButtonElement>(null)
  const capsuleRef = useRef<HTMLButtonElement>(null)
  const imagesRef = useRef<HTMLDivElement>(null)
  const prevHeightRef = useRef(42)

  const [isDragging, setIsDragging] = useState(false)
  const [isSingleLine, setIsSingleLine] = useState(true)
  const [submitHover, setSubmitHover] = useState(false)
  const [attachHover, setAttachHover] = useState(false)
  const [imageHintId, setImageHintId] = useState<string | null>(null)
  const [isComposerCollapsed, setIsComposerCollapsed] = useState(portalManaged)
  const [showSizePicker, setShowSizePicker] = useState(false)
  const [showMobileUploadMenu, setShowMobileUploadMenu] = useState(false)
  const [maskPreviewUrl, setMaskPreviewUrl] = useState('')
  const [compressingReferences, setCompressingReferences] = useState(false)
  const [imageDragIndex, setImageDragIndex] = useState<number | null>(null)
  const [imageDragOverIndex, setImageDragOverIndex] = useState<number | null>(null)
  const [atImageMenuIndex, setAtImageMenuIndex] = useState(0)
  const [atImageMenuDismissed, setAtImageMenuDismissed] = useState(false)
  const [touchDragPreview, setTouchDragPreview] = useState<{ src: string; x: number; y: number } | null>(null)
  const handleRef = useRef<HTMLButtonElement>(null)
  const dragTouchRef = useRef({ startY: 0, moved: false })
  const suppressHandleClickUntilRef = useRef(0)
  const imageDragIndexRef = useRef<number | null>(null)
  const imageTouchDragRef = useRef({ index: null as number | null, startX: 0, startY: 0, moved: false })
  const imageDragOverIndexRef = useRef<number | null>(null)
  const imageDragPreviewRef = useRef<HTMLElement | null>(null)
  const suppressImageClickRef = useRef(false)
  const replaceImageTargetRef = useRef<{ index: number; id: string } | null>(null)
  const isUserInputRef = useRef(false)
  const imageHintLockedRef = useRef(false)
  const imageHintReleaseRef = useRef<(() => void) | null>(null)
  const [cursorPos, setCursorPos] = useState(0)
  const [menuLeft, setMenuLeft] = useState(0)
  const maskConflictNoticeShownRef = useRef(false)
  const isMobile = useIsMobile()
  const inputBarPresentation = getInputBarPresentation(isComposerCollapsed)

  // Explicit actions such as reusing a prompt or choosing a starter should reveal
  // their populated draft. Typing and restoring a mode never override collapse.
  useEffect(() => {
    if (!portalManaged) return
    const reveal = () => {
      setIsComposerCollapsed(false)
      window.requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }))
    }
    window.addEventListener(INPUT_BAR_EXPAND_EVENT, reveal)
    const unsubscribe = useStore.subscribe((next, previous) => {
      if (next.appMode !== previous.appMode) { setIsComposerCollapsed(true); return }
      if (isUserInputRef.current) return
      if ((next.prompt !== previous.prompt && next.prompt.trim()) || next.inputImages.length > previous.inputImages.length) {
        setIsComposerCollapsed(false)
      }
    })
    return () => { unsubscribe(); window.removeEventListener(INPUT_BAR_EXPAND_EVENT, reveal) }
  }, [portalManaged])

  const collapseComposer = useCallback(() => {
    setAtImageMenuDismissed(true)
    setAtImageMenuIndex(0)
    setShowMobileUploadMenu(false)
    setShowSizePicker(false)
    dismissAllTooltips()
    setIsComposerCollapsed(true)
    window.requestAnimationFrame(() => {
      const welcomeStart = document.querySelector<HTMLButtonElement>('[data-aap-agent-start]')
      if (welcomeStart && welcomeStart.getClientRects().length) welcomeStart.focus({ preventScroll: true })
      else expandButtonRef.current?.focus()
    })
  }, [])

  const expandComposer = useCallback(() => {
    setIsComposerCollapsed(false)
    const focusTarget = getInputBarExpandFocusTarget(isMobile)
    window.requestAnimationFrame(() => {
      const collapseControl = focusTarget === 'mobile'
        ? mobileCollapseButtonRef.current
        : collapseButtonRef.current
      collapseControl?.focus()
    })
  }, [isMobile])

  const updateInputBarClearance = useCallback(() => {
    const bar = inputBarRef.current
    const capsule = capsuleRef.current
    if (!bar || isComposerCollapsed && !capsule) return
    // The inner composer and capsule animate with translateY. Their rects are
    // transient and transforms do not trigger ResizeObserver after settling.
    const clearance = getInputBarClearance(window.innerHeight, bar.getBoundingClientRect(), isComposerCollapsed ? capsule!.offsetHeight : undefined)
    const root = document.documentElement
    const next = `${clearance}px`
    if (root.style.getPropertyValue('--input-bar-clearance') === next) return
    // Let the chat capture its pre-resize reading position before padding changes.
    window.dispatchEvent(new Event(INPUT_BAR_LAYOUT_EVENT))
    root.style.setProperty('--input-bar-clearance', next)
  }, [isComposerCollapsed])

  useLayoutEffect(() => {
    const visibleElement = inputBarRef.current
    if (!visibleElement) return

    const frame = window.requestAnimationFrame(updateInputBarClearance)
    const observer = new ResizeObserver(updateInputBarClearance)
    observer.observe(visibleElement)

    const visualViewport = window.visualViewport
    window.addEventListener('resize', updateInputBarClearance)
    visualViewport?.addEventListener('resize', updateInputBarClearance)
    visualViewport?.addEventListener('scroll', updateInputBarClearance)

    return () => {
      window.cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('resize', updateInputBarClearance)
      visualViewport?.removeEventListener('resize', updateInputBarClearance)
      visualViewport?.removeEventListener('scroll', updateInputBarClearance)
    }
  }, [isComposerCollapsed, updateInputBarClearance])
  useLayoutEffect(() => () => { document.documentElement.style.removeProperty('--input-bar-clearance') }, [])
  const imageHintTimerRef = useRef<number | null>(null)
  const [nInput, setNInput] = useState(String(params.n))
  const [nInputFocused, setNInputFocused] = useState(false)
  const dragCounter = useRef(0)

  const currentActiveProfile = useMemo(() => getActiveApiProfile(settings), [settings])
  const activeProfile = useMemo(() => (
    settings.reuseTaskApiProfileTemporarily && reusedTaskApiProfileId
      ? settings.profiles.find((profile) => profile.id === reusedTaskApiProfileId) ?? currentActiveProfile
      : currentActiveProfile
  ), [currentActiveProfile, reusedTaskApiProfileId, settings])
  const activeAgentConversation = appMode === 'agent'
    ? agentConversations.find((conversation) => conversation.id === activeAgentConversationId) ?? null
    : null
  const activeAgentIsRunning = Boolean(activeAgentConversation?.rounds.some((round) => round.status === 'running'))
  const effectiveSettings = useMemo(() => (
    activeProfile.id === currentActiveProfile.id
      ? settings
      : normalizeSettings({ ...settings, activeProfileId: activeProfile.id })
  ), [activeProfile.id, currentActiveProfile.id, settings])
  const agentImageModel = normalizeAgentImageModel(settings.agentImageModel)
  const paramsNormalizationSettings = useMemo(() => {
    if (appMode !== 'agent') return effectiveSettings
    const normalized = normalizeSettings(effectiveSettings)
    const agentImageModelRoute = getBananaModelRoute(agentImageModel)
    const agentImageApiMode = agentImageModelRoute === 'openai-responses' ? 'responses' : 'images'
    const nextProfiles = normalized.profiles.map((profile) =>
      profile.id === activeProfile.id
        ? {
            ...profile,
            provider: 'openai',
            apiMode: agentImageApiMode,
            model: agentImageModel,
          }
        : profile,
    )
    return normalizeSettings({
      ...normalized,
      provider: 'openai',
      apiMode: agentImageApiMode,
      model: agentImageModel,
      profiles: nextProfiles,
      activeProfileId: activeProfile.id,
    })
  }, [appMode, effectiveSettings, activeProfile.id, agentImageModel])
  const showImageAccount = appMode === 'gallery' && currentActiveProfile.id !== 'portal-managed' && canUseImageAccount(activeProfile)
  const showAgentAccount = appMode === 'agent' && canUseAgentAccount(currentActiveProfile)
  type Billing = 'legacy' | 'loading' | 'missing' | {accountId:string;mask:string;model:string;textId?:string;textModel?:string}
  const [imageBilling, setImageBilling] = useState<Billing>('legacy')
  const [agentBilling, setAgentBilling] = useState<Billing>('legacy')
  const [toolBilling, setToolBilling] = useState<Billing>('legacy')
  const [unified, setUnified] = useState(false)
  const toolRequest = useRef(0)
  useLayoutEffect(() => {
    toolRequest.current++
    setToolBilling('legacy')
    setUnified(false)
  }, [appMode, activeAgentConversationId])
  const requiresTool = !!activeAgentConversation?.rounds.some(round => round.workbenchImageTool)
  const unifiedMode = requiresTool ? !!activeAgentConversation?.rounds.some(round => round.workbenchUnified) : unified
  const toolSelected = appMode === 'agent' && (requiresTool || toolBilling !== 'legacy')
  const toolAvailable = showAgentAccount && canUseImageAccount(getActiveApiProfile(paramsNormalizationSettings))
  const toolChoice = toolAvailable && typeof toolBilling === 'object' && toolBilling.model === agentImageModel &&
    (unifiedMode ? toolBilling.textId && toolBilling.textModel === settings.agentTextModel : !toolBilling.textId) ? toolBilling : undefined
  async function selectToolAccount(all = unifiedMode) {
    const request = ++toolRequest.current
    setToolBilling('loading')
    try {
      const { accountId, mask } = await window.workbench!.imageAccount()
      const text = all ? await window.workbench!.agentAccount() : undefined
      if (all && !text?.accountId) throw Error()
      if (request === toolRequest.current) setToolBilling({ accountId, mask, model: agentImageModel,
        textId: text?.accountId, textModel: settings.agentTextModel })
    } catch { if (request === toolRequest.current) setToolBilling('missing') }
  }
  const billing = showAgentAccount ? agentBilling : imageBilling
  const setBilling = showAgentAccount ? setAgentBilling : setImageBilling
  const billingModel = showAgentAccount ? settings.agentTextModel : activeProfile.model
  const usingAccount = !toolSelected && (showImageAccount || showAgentAccount) && billing !== 'legacy'
  const textOnly = showAgentAccount && (usingAccount || Boolean(activeAgentConversation?.rounds.some(round => round.workbenchText)))
  const chosen = usingAccount && typeof billing === 'object' && billing.model === billingModel ? billing : undefined
  async function selectBilling() {
    setBilling('loading')
    try {
      const account = await (showAgentAccount ? window.workbench!.agentAccount() : window.workbench!.imageAccount())
      setBilling({...account,model:billingModel})
    } catch { setBilling('missing') }
  }
  const hasSubmitApiConfig = toolSelected ? Boolean(toolChoice && !textOnly && (unifiedMode || currentActiveProfile.apiKey))
    : usingAccount || textOnly ? Boolean(chosen) : Boolean(activeProfile.apiKey)
  const canSubmit = Boolean(prompt.trim() && hasSubmitApiConfig && !activeAgentIsRunning && !compressingReferences)
  const submitButtonAriaLabel = activeAgentIsRunning
    ? '停止生成'
    : hasSubmitApiConfig
    ? maskDraft ? '遮罩编辑' : '生成图像'
    : '请先配置 API'
  const submitTooltipText = activeAgentIsRunning ? '停止生成' : '尚未完成 API 配置，请在右上角设置中进行'
  const promptPlaceholder = textOnly
    ? '输入消息，使用工作台账户进行纯文本对话…'
    : '描述你想生成的图片，可输入 @ 来指定参考图...'
  const submitCurrentMode = useCallback(() => {
    if (appMode === 'agent') {
      if (textOnly && !chosen) return
      if (toolSelected && (!toolChoice || textOnly)) return
      void submitAgentMessage(chosen, toolChoice)
    } else {
      if (usingAccount && !chosen) return
      void submitTask(chosen ? {imageAccount:chosen} : undefined)
    }
  }, [appMode, textOnly, usingAccount, chosen, toolSelected, toolChoice])
  const stopActiveAgentResponse = useCallback(() => {
    stopAgentResponse(activeAgentConversationId)
  }, [activeAgentConversationId])
  const syncPromptFromContentEditable = useCallback(() => {
    const el = textareaRef.current
    if (!el) return
    isUserInputRef.current = true
    const range = getContentEditableSelection(el)
    setCursorPos(range.start)
    syncMentionTagSelection(el)
    setPrompt(getContentEditablePlainText(el))
  }, [setPrompt])
  const activeProvider = activeProfile.provider
  const isFalProvider = activeProvider === 'fal'
  const agentAutoImageCount = appMode === 'agent'
  const outputImageLimit = getOutputImageLimitForSettings(paramsNormalizationSettings)
  const isFalTextToImage = isFalProvider && inputImages.length === 0
  const nDraftValue = Number(nInput)
  const effectiveNValue = Number.isNaN(nDraftValue) ? params.n : nDraftValue
  const nLimitHintText = agentAutoImageCount
    ? 'Agent 模式下数量由模型根据提示词自动决定'
    : isFalProvider
    ? `fal.ai 最大请求数量为 ${outputImageLimit}`
    : `OpenAI 最大请求数量为 ${outputImageLimit}`
  const resolvedGalleryModel = normalizeBananaModelId((getImageGenerationModel(activeProfile) || activeProfile.model).replace(/^openai\//, ''))
  const galleryModel = resolvedGalleryModel || DEFAULT_GALLERY_MODEL
  const activeImageModel = getActiveBananaModelForMode(appMode === 'video' ? 'gallery' : appMode, galleryModel, agentImageModel)
  const usesMidjourneyControls = activeProvider === 'openai' && isMidjourneyModel(activeImageModel)
  const usesSeedream55Controls = activeProvider === 'openai' && isSeedream55FamilyModel(activeImageModel)
  const usesSeedream55Visionary = usesSeedream55Controls && isSeedream55VisionaryModel(activeImageModel)
  const seedream55Size = getSeedream55LineSizeSelection(activeImageModel, params)
  const streamConcurrentByN = activeProfile.provider === 'openai' && activeProfile.streamImages === true && !usesSeedream55Controls && !isVectorOrAnimatedFormat(params.output_format) && !agentAutoImageCount && effectiveNValue > 1
  const referenceImageLimit = getImageReferenceLimit(activeImageModel)
  const hideOutputCompression = portalManaged && activeImageModel.startsWith('gpt-')
  const supportedSizeTiers = getBananaSupportedSizeTiers(activeImageModel)
  const hasSingleSizeTier = supportedSizeTiers.length === 1
  const sizeForControls = hasSingleSizeTier && supportedSizeTiers[0] === '4K'
    ? normalize4KImageSize(params.size)
    : isFalTextToImage && params.size === 'auto' ? DEFAULT_FAL_IMAGE_SIZE : params.size
  const displaySize = normalizeImageSize(sizeForControls) || DEFAULT_PARAMS.size
  const usesGeminiParamControls = usesGeminiImageParams(activeImageModel)
  const usesNanoBanana3Controls = isNanoBanana3Model(activeImageModel)
  const usesGeminiGalleryParams = appMode === 'gallery' && usesGeminiImageParams(galleryModel)
  const transparentOutputAvailable = appMode === 'gallery' && !usesGeminiGalleryParams && !usesMidjourneyControls && !usesSeedream55Controls
  const showTransparentOutputControl = transparentOutputAvailable && (params.output_format === 'png' || isVectorOrAnimatedFormat(params.output_format))
  const desktopParamGridColumns = hideOutputCompression
    ? showTransparentOutputControl ? 'grid-cols-7' : 'grid-cols-6'
    : getBananaDesktopParamGridColumnsForMode(appMode === 'video' ? 'gallery' : appMode, galleryModel, agentImageModel)
  const transparentOutputEnabled = showTransparentOutputControl && params.transparent_output
  const geminiAspectRatio = normalizeGeminiAspectRatio(params.geminiAspectRatio ?? params.size)
  const geminiImageSize = normalizeGeminiImageSize(params.geminiImageSize ?? '2K')
  const nanoBanana3LayerDecompositionHint = '如果需要拆分图层，请在提示词中明确写出；只勾选位图分层不会触发拆分。'
  const pickerImageSize = usesSeedream55Controls ? seedream55Size.resolution
    : usesGeminiParamControls ? geminiImageSize : getImageSizeTier(sizeForControls)
  const geminiRatioOptions = GEMINI_ASPECT_RATIOS.map((ratio) => ({
    label: (
      <span className="inline-flex items-center gap-2">
        <span
          className="inline-block rounded-sm border border-[color:var(--app-border-strong)] bg-[color:var(--app-bg-soft)]"
          style={(() => {
            const [wText, hText] = ratio.split(':')
            const w = Number(wText)
            const h = Number(hText)
            const maxSide = 16
            const scale = maxSide / Math.max(w, h)
            return {
              width: `${Math.max(6, Math.round(w * scale))}px`,
              height: `${Math.max(6, Math.round(h * scale))}px`,
            }
          })()}
        />
        <span>{ratio}</span>
      </span>
    ),
    value: ratio,
  }))
  const geminiImageSizeOptions = GEMINI_IMAGE_SIZES.filter(imageSize => imageSize !== '8K' || usesNanoBanana3Controls).map((imageSize) => ({
    label: `${imageSize} / ${getGeminiOutputPixels(geminiAspectRatio, imageSize)}`,
    value: imageSize,
  }))

  const qualityOptions = isFalProvider
    ? [
        { label: 'low', value: 'low' },
        { label: 'medium', value: 'medium' },
        { label: 'high', value: 'high' },
      ]
    : getBananaQualityOptions(activeImageModel).map((quality) => ({ label: quality, value: quality }))
  const atImageLimit = inputImages.length >= referenceImageLimit
  const uploadImageTooltipText = atImageLimit ? `参考图数量已达上限（${referenceImageLimit} 张），无法继续添加` : `上传图片（最多 ${referenceImageLimit} 张参考图）`
  const sizeHint = useHintTooltip({ enabled: () => isFalTextToImage })
  const qualityHint = useHintTooltip({ enabled: () => settings.codexCli || isFalProvider })
  const nLimitHint = useHintTooltip({ autoHideMs: 2000 })
  const maskTargetImage = maskDraft
    ? inputImages.find((img) => img.id === maskDraft.targetImageId) ?? null
    : null
  const referenceImages = maskTargetImage
    ? inputImages.filter((img) => img.id !== maskTargetImage.id)
    : inputImages
  const cursorPosition = cursorPos
  const visiblePrompt = stripImageMentionMarkers(prompt)
  const agentOutputImageOptions = useMemo<AtImageOption[]>(() => {
    if (!activeAgentConversation) return []
    return getActiveAgentRounds(activeAgentConversation).flatMap((round) =>
      collectAgentRoundOutputImageSlots(round, tasks).flatMap((imageId, imageIndex) => {
        if (!imageId) return []
        const label = `@第${round.index}轮图${imageIndex + 1}`
        return {
          type: 'agent-output' as const,
          key: `agent-output:${round.id}:${imageIndex}:${imageId}`,
          label,
          imageId,
          insertText: label,
        }
      }),
    )
  }, [activeAgentConversation, tasks])
  const atImageSourceCount = inputImages.length + agentOutputImageOptions.length
  const atImageQuery = isCursorInSelectedImageMention(prompt, cursorPosition)
    ? null
    : getAtImageQuery(visiblePrompt, cursorPosition, { length: atImageSourceCount })
  const atImageOptions = atImageQuery
    ? [
        ...inputImages
          .map((img, index) => ({
            type: 'input',
            key: `input:${img.id}:${index}`,
            label: getImageMentionLabel(index),
            imageId: img.id,
            dataUrl: img.dataUrl,
            imageIndex: index,
          } satisfies AtImageOption))
          .filter((option) => imageMentionMatches(atImageQuery.query, option.imageIndex)),
        ...agentOutputImageOptions.filter((option) => agentImageMentionMatches(atImageQuery.query, option.label)),
      ]
    : []
  const showAtImageMenu = !atImageMenuDismissed && atImageOptions.length > 0





  const selectAtImageOption = useCallback((option: AtImageOption) => {
    const el = textareaRef.current
    const cursor = el ? getContentEditableCursor(el) : prompt.length
    const query = getAtImageQuery(stripImageMentionMarkers(prompt), cursor, { length: atImageSourceCount })
    setAtImageMenuDismissed(true)
    setAtImageMenuIndex(0)
    if (!query) return

    const mentionText = option.type === 'input' ? getImageMentionLabel(option.imageIndex) : option.insertText
    const nextCursor = query.start + mentionText.length
    if (el) {
      el.focus()
      setContentEditableSelection(el, query.start, cursor)
      if (document.execCommand('insertHTML', false, getMentionTagHtml(mentionText))) {
        setContentEditableCursor(el, nextCursor)
        syncPromptFromContentEditable()
        return
      }
    }

    const next = option.type === 'input'
      ? insertImageMentionAtVisibleRange(prompt, query.start, cursor, option.imageIndex)
      : insertTextMentionAtVisibleRange(prompt, query.start, cursor, option.insertText)
    isUserInputRef.current = false
    setPrompt(next.prompt)
    window.setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus()
        setContentEditableCursor(textareaRef.current, next.cursor)
      }
    }, 0)
  }, [atImageSourceCount, prompt, setPrompt, syncPromptFromContentEditable])



  const insertPromptTextAtSelection = useCallback((text: string) => {
    const el = textareaRef.current
    if (el) {
      el.focus()
      if (document.execCommand('insertText', false, text)) {
        syncPromptFromContentEditable()
        return
      }
    }

    const selection = el ? getContentEditableSelection(el) : { start: prompt.length, end: prompt.length }
    const promptStart = getPromptIndexFromVisibleIndex(prompt, selection.start)
    const promptEnd = getPromptIndexFromVisibleIndex(prompt, selection.end)
    const nextPrompt = `${prompt.slice(0, promptStart)}${text}${prompt.slice(promptEnd)}`
    const nextCursor = selection.start + text.length
    isUserInputRef.current = false
    setPrompt(nextPrompt)
    window.setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus()
        setContentEditableCursor(textareaRef.current, nextCursor)
      }
    }, 0)
  }, [prompt, setPrompt, syncPromptFromContentEditable])

  const handleClearPrompt = useCallback(() => {
    isUserInputRef.current = false
    setPrompt('')
    if (textareaRef.current) {
      textareaRef.current.innerHTML = ''
      textareaRef.current.focus()
    }
  }, [setPrompt])

  useEffect(() => {
    if (agentAutoImageCount) return
    setNInput(String(params.n))
  }, [agentAutoImageCount, params.n])

  useEffect(() => {
    const normalizedParams = normalizeParamsForSettings(params, paramsNormalizationSettings, { hasInputImages: inputImages.length > 0, agent: appMode === 'agent' })
    if (hideOutputCompression) normalizedParams.output_compression = null
    const patch = getChangedParams(params, normalizedParams)
    if (Object.keys(patch).length) {
      setParams(patch)
    }
  }, [appMode, hideOutputCompression, inputImages.length, params, paramsNormalizationSettings, setParams])

  useEffect(() => () => {
    if (imageHintTimerRef.current != null) {
      window.clearTimeout(imageHintTimerRef.current)
    }
    imageHintReleaseRef.current?.()
  }, [])

  useEffect(() => {
    let cancelled = false
    if (!maskDraft || !maskTargetImage) {
      setMaskPreviewUrl('')
      return
    }

    createMaskPreviewDataUrl(maskTargetImage.dataUrl, maskDraft.maskDataUrl)
      .then((url) => {
        if (!cancelled) setMaskPreviewUrl(url)
      })
      .catch(() => {
        if (!cancelled) setMaskPreviewUrl('')
      })

    return () => {
      cancelled = true
    }
  }, [maskDraft, maskTargetImage?.id, maskTargetImage?.dataUrl])

  const commitN = useCallback(() => {
    nLimitHint.hide()
    if (agentAutoImageCount) {
      return
    }
    const nextValue = Number(nInput)
    const normalizedValue =
      nInput.trim() === '' ? DEFAULT_PARAMS.n : Number.isNaN(nextValue) ? params.n : nextValue
    const clampedValue = Math.min(outputImageLimit, Math.max(1, normalizedValue))
    setNInput(String(clampedValue))
    setParams({ n: clampedValue })
  }, [agentAutoImageCount, nInput, nLimitHint, outputImageLimit, params.n, setParams])

  const showNLimitHint = useCallback(() => {
    nLimitHint.show()
  }, [nLimitHint])

  const hideNLimitHint = useCallback(() => {
    nLimitHint.hide()
  }, [nLimitHint])

  const showAgentNHint = useCallback(() => {
    if (agentAutoImageCount) showNLimitHint()
  }, [agentAutoImageCount, showNLimitHint])

  const clearAgentNHintTouchTimer = useCallback(() => {
    nLimitHint.clearTimer()
  }, [nLimitHint])

  const startAgentNHintTouch = useCallback(() => {
    if (!agentAutoImageCount) return
    nLimitHint.startTouch()
  }, [agentAutoImageCount, nLimitHint])

  const handleNInputChange = useCallback((value: string) => {
    if (agentAutoImageCount) {
      return
    }
    setNInput(value)
    const nextValue = Number(value)
    if (!Number.isNaN(nextValue) && nextValue > outputImageLimit) {
      showNLimitHint()
    } else {
      hideNLimitHint()
    }
  }, [agentAutoImageCount, hideNLimitHint, outputImageLimit, showNLimitHint])

  const handleNLimitIncreaseAttempt = useCallback((preventDefault: () => void) => {
    if (agentAutoImageCount) {
      preventDefault()
      showNLimitHint()
      return
    }
    const currentValue = Number(nInput)
    const effectiveValue = Number.isNaN(currentValue) ? params.n : currentValue
    if (!nInputFocused || effectiveValue < outputImageLimit) return

    preventDefault()
    showNLimitHint()
  }, [agentAutoImageCount, nInput, nInputFocused, outputImageLimit, params.n, showNLimitHint])

  const clearImageHintTimer = () => {
    if (imageHintTimerRef.current != null) {
      window.clearTimeout(imageHintTimerRef.current)
      imageHintTimerRef.current = null
    }
  }

  const showImageHint = (id: string) => setImageHintId(id)

  const hideImageHint = () => {
    if (imageHintLockedRef.current) return
    setImageHintId(null)
    clearImageHintTimer()
  }

  const hideLockedImageHint = () => {
    imageHintLockedRef.current = false
    imageHintReleaseRef.current?.()
    imageHintReleaseRef.current = null
    setImageHintId(null)
    clearImageHintTimer()
  }

  const showImageHintUntilRelease = (id: string) => {
    if (imageHintLockedRef.current) {
      setImageHintId(id)
      return
    }
    imageHintLockedRef.current = true
    setImageHintId(id)
    const release = () => {
      window.removeEventListener('mouseup', release)
      window.removeEventListener('pointerup', release)
      window.removeEventListener('dragend', release)
      if (imageHintReleaseRef.current === release) {
        imageHintReleaseRef.current = null
        imageHintLockedRef.current = false
        setImageHintId(null)
        clearImageHintTimer()
      }
    }
    imageHintReleaseRef.current = release
    window.addEventListener('mouseup', release)
    window.addEventListener('pointerup', release)
    window.addEventListener('dragend', release)
  }

  const handleFiles = async (files: FileList | File[]) => {
    try {
      const currentCount = useStore.getState().inputImages.length
      if (currentCount >= referenceImageLimit) {
        useStore.getState().showToast(
          `参考图数量已达上限（${referenceImageLimit} 张），无法继续添加`,
          'error',
        )
        return
      }

      const remaining = referenceImageLimit - currentCount
      const accepted = Array.from(files).filter((f) => f.type.startsWith('image/'))
      const toAdd = accepted.slice(0, remaining)
      const discarded = accepted.length - toAdd.length

      for (const file of toAdd) {
        await addImageFromFile(file)
      }

      if (discarded > 0) {
        useStore.getState().showToast(
          `已达上限 ${referenceImageLimit} 张，${discarded} 张图片被丢弃`,
          'error',
        )
      }
    } catch (err) {
      useStore.getState().showToast(
        `图片添加失败：${err instanceof Error ? err.message : String(err)}`,
        'error',
      )
    }
  }

  const handleFilesRef = useRef(handleFiles)
  handleFilesRef.current = handleFiles

  const openReplaceReferenceFilePicker = useCallback((idx: number, imageId: string) => {
    replaceImageTargetRef.current = { index: idx, id: imageId }
    replaceFileInputRef.current?.click()
  }, [])

  const commitReferenceEditChoice = useCallback((choice: 'replace-reference' | 'add-mask', remember?: boolean) => {
    if (remember) setSettings({ referenceImageEditAction: choice })
  }, [setSettings])

  const handleEditReferenceImage = useCallback((img: (typeof inputImages)[number], idx: number, isMaskTarget: boolean) => {
    if (isMaskTarget) {
      setMaskEditorImageId(img.id)
      return
    }

    if (settings.referenceImageEditAction === 'replace-reference') {
      openReplaceReferenceFilePicker(idx, img.id)
      return
    }

    if (settings.referenceImageEditAction === 'add-mask') {
      setMaskEditorImageId(img.id)
      return
    }

    setConfirmDialog({
      title: '编辑参考图',
      message: '请选择这次要执行的操作。若不勾选下方的选项，则每次都询问；勾选后可在 **设置-习惯配置** 修改选择。',
      checkbox: { label: '以后默认执行此选择' },
      buttons: [
        {
          label: '替换参考图',
          tone: 'secondary',
          action: (remember) => {
            commitReferenceEditChoice('replace-reference', remember)
            openReplaceReferenceFilePicker(idx, img.id)
          },
        },
        {
          label: '添加遮罩',
          tone: 'primary',
          action: (remember) => {
            commitReferenceEditChoice('add-mask', remember)
            setMaskEditorImageId(img.id)
          },
        },
      ],
    })
  }, [commitReferenceEditChoice, openReplaceReferenceFilePicker, setConfirmDialog, setMaskEditorImageId, settings.referenceImageEditAction])

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    await handleFilesRef.current(e.target.files || [])
    e.target.value = ''
  }

  const handleReplaceFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    const target = replaceImageTargetRef.current
    replaceImageTargetRef.current = null
    if (!file || !target) return

    try {
      const image = await createInputImageFromFile(file)
      if (!image) {
        showToast('请选择有效图片', 'error')
        return
      }

      const currentImages = useStore.getState().inputImages
      const currentIdx = currentImages.findIndex((item) => item.id === target.id)
      const targetIdx = currentIdx >= 0 ? currentIdx : target.index
      const previous = currentImages[targetIdx]
      if (!previous) {
        void deleteImageIfUnreferenced(image.id)
        showToast('原参考图已不存在', 'error')
        return
      }
      if (previous.id === image.id) {
        showToast('参考图未变化', 'info')
        return
      }
      if (currentImages.some((item, itemIdx) => itemIdx !== targetIdx && item.id === image.id)) {
        showToast('这张图片已在参考图中', 'info')
        return
      }

      replaceInputImage(targetIdx, image)
      showToast('参考图已替换', 'success')
    } catch (err) {
      showToast(`参考图替换失败：${err instanceof Error ? err.message : String(err)}`, 'error')
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (showAtImageMenu) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setAtImageMenuIndex((idx) => (idx + 1) % atImageOptions.length)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setAtImageMenuIndex((idx) => (idx - 1 + atImageOptions.length) % atImageOptions.length)
        return
      }
      if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
        e.preventDefault()
        selectAtImageOption(atImageOptions[atImageMenuIndex] ?? atImageOptions[0])
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setAtImageMenuIndex(0)
        textareaRef.current?.blur()
        return
      }
    }

    // 阻止 contentEditable 默认换行
    if (e.key === 'Enter') {
      e.preventDefault()

      const isModifier = e.ctrlKey || e.metaKey

      if (appMode === 'agent' ? getAgentEnterSubmit(settings) : settings.enterSubmit) {
        if (e.shiftKey) {
          insertPromptTextAtSelection('\n')
        } else if (!isModifier) {
          if (canSubmit) submitCurrentMode()
        }
      } else {
        if (isModifier) {
          if (canSubmit) submitCurrentMode()
        } else {
          insertPromptTextAtSelection('\n')
        }
      }
      return
    }
  }

  const handlePromptPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const text = e.clipboardData.getData('text/plain')
    if (!text) return
    if (Array.from(e.clipboardData.items).some((item) => item.type.startsWith('image/'))) return

    e.preventDefault()
    insertPromptTextAtSelection(text.replace(/\r\n?/g, '\n'))
  }

  const handlePromptCopy = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const el = textareaRef.current
    if (!el) return

    const selection = getContentEditableSelection(el)
    if (selection.start === selection.end) return

    const promptStart = getPromptIndexFromVisibleIndex(prompt, selection.start)
    const promptEnd = getPromptIndexFromVisibleIndex(prompt, selection.end)
    const text = stripImageMentionMarkers(prompt.slice(promptStart, promptEnd))
    const copyText = /^\s*@图\d+\s*$/.test(text) ? text.trim() : text

    e.preventDefault()
    e.clipboardData.setData('text/plain', copyText)
  }

  // 粘贴图片
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items
      if (!items) return
      const imageFiles: File[] = []
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile()
          if (file) imageFiles.push(file)
        }
      }
      if (imageFiles.length > 0) {
        e.preventDefault()
        handleFilesRef.current(imageFiles)
      }
    }
    document.addEventListener('paste', handlePaste)
    return () => document.removeEventListener('paste', handlePaste)
  }, [])

  // 拖拽图片 - 监听整个页面
  useEffect(() => {
    const handleDragEnter = (e: DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      dragCounter.current++
      if (e.dataTransfer?.types.includes('Files')) {
        setIsDragging(true)
      }
    }

    const handleDragOver = (e: DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
    }

    const handleDragLeave = (e: DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      dragCounter.current--
      if (dragCounter.current === 0) {
        setIsDragging(false)
      }
    }

    const handleDrop = (e: DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      dragCounter.current = 0
      setIsDragging(false)
      const files = e.dataTransfer?.files
      if (files && files.length > 0) {
        handleFilesRef.current(files)
        return
      }

      const transferredText = e.dataTransfer?.getData('text/plain')
      
      const imageIds = transferredText?.startsWith('agent-images:') 
        ? transferredText.slice('agent-images:'.length).split(',') 
        : transferredText?.startsWith('agent-image:')
        ? [transferredText.slice('agent-image:'.length)]
        : []

      if (imageIds.length > 0) {
        Promise.all(imageIds.map(async (imageId) => {
          const dataUrl = await ensureImageCached(imageId)
          if (!dataUrl) {
            showToast('部分图片已不存在', 'error')
            return
          }
          addInputImage({ id: imageId, dataUrl })
        })).then(() => {
          showToast('已上传图片', 'success')
        }).catch((err) => showToast(`上传图片失败：${err instanceof Error ? err.message : String(err)}`, 'error'))
      }
    }

    document.addEventListener('dragenter', handleDragEnter)
    document.addEventListener('dragover', handleDragOver)
    document.addEventListener('dragleave', handleDragLeave)
    document.addEventListener('drop', handleDrop)

    return () => {
      document.removeEventListener('dragenter', handleDragEnter)
      document.removeEventListener('dragover', handleDragOver)
      document.removeEventListener('dragleave', handleDragLeave)
      document.removeEventListener('drop', handleDrop)
    }
  }, [addInputImage, showToast])

  const adjustTextareaHeight = useCallback(() => {
    const el = textareaRef.current
    if (!el) return

    // 计算图片区域和其他固定元素占用的高度
    const imagesHeight = imagesRef.current?.offsetHeight ?? 0
    const fixedOverhead = imagesHeight + 140

    // textarea 最大高度 = 页面 40% 减去固定开销，至少保留 80px
    const maxH = Math.max(window.innerHeight * 0.4 - fixedOverhead, 80)

    // 1. 关闭过渡动画，设高度为 0 以获取真实的文本内容高度
    el.style.transition = 'none'
    el.style.height = '0'
    el.style.overflowY = 'hidden'
    const scrollH = el.scrollHeight

    const placeholderEl = el.parentElement?.querySelector('.prompt-placeholder')
    const placeholderH = placeholderEl ? placeholderEl.scrollHeight : 0
    const minH = Math.max(42, placeholderH)

    const desired = Math.max(scrollH, minH)
    const targetH = desired > maxH ? maxH : desired

    // 判断是否只有一行
    setIsSingleLine(desired <= minH)

    // 2. 将高度设回上一次的实际高度，强制重绘，准备开始动画
    el.style.height = prevHeightRef.current + 'px'
    void el.offsetHeight

    // 3. 恢复平滑过渡，并设置目标高度
    el.style.transition = 'height 150ms ease, border-color 200ms, box-shadow 200ms'
    el.style.height = targetH + 'px'
    el.style.overflowY = desired > maxH ? 'auto' : 'hidden'

    prevHeightRef.current = targetH
  }, [])

  // 将 prompt 同步渲染到 contentEditable（含胶囊 tag）
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    // 用户正在输入时不重新渲染 DOM，避免光标跳动
    if (isUserInputRef.current) {
      isUserInputRef.current = false
      return
    }
    const parts = getPromptMentionParts(prompt, inputImages)
    const html = prompt
      ? parts.map((part) =>
          part.type === 'mention'
              ? `<span contenteditable="false" class="mention-tag" data-mention-text="${part.mentionText ?? getSelectedImageMentionLabel(part.imageIndex ?? 0)}">${part.text}</span>`
            : part.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        ).join('')
      : ''
    if (el.innerHTML !== html) {
      el.innerHTML = html
    }
  }, [prompt, inputImages])

  useEffect(() => {
    adjustTextareaHeight()
  }, [prompt, inputImages, adjustTextareaHeight])

  // 监听 selectionchange 以在光标移动时更新位置（contentEditable 的 onSelect 不可靠）
  useEffect(() => {
    const handleSelectionChange = () => {
      const el = textareaRef.current
      if (!el) return
      const sel = window.getSelection()
      if (!sel || sel.rangeCount === 0) return

      const domRange = sel.getRangeAt(0)
      try {
        if (!domRange.intersectsNode(el)) {
          syncMentionTagSelection(el)
          return
        }
      } catch {
        return
      }

      const range = getContentEditableSelection(el)
      setCursorPos(range.start)
      syncMentionTagSelection(el)

      const rangeRect = domRange.getBoundingClientRect()
      const elRect = el.getBoundingClientRect()
      if (rangeRect.width === 0 && rangeRect.height === 0) return
      setMenuLeft(rangeRect.left - elRect.left)
    }
    document.addEventListener('selectionchange', handleSelectionChange)
    return () => document.removeEventListener('selectionchange', handleSelectionChange)
  }, [])

  // 点击屏幕外部、空白处、卡片间隙等，使输入栏相关输入框失焦
  useEffect(() => {
    const handleGlobalMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null
      if (!target) return

      if (document.activeElement instanceof HTMLElement) {
        // 如果当前聚焦的元素属于输入栏（主输入框、数量输入框等）
        if (document.activeElement.closest('[data-input-bar]')) {
          // 如果点击的区域不在输入栏内部
          if (!target.closest('[data-input-bar]')) {
            document.activeElement.blur()
          }
        }
      }
    }

    document.addEventListener('mousedown', handleGlobalMouseDown, true)
    return () => {
      document.removeEventListener('mousedown', handleGlobalMouseDown, true)
    }
  }, [])
  useEffect(() => {
    adjustTextareaHeight()
  }, [inputImages.length, Boolean(maskDraft), maskPreviewUrl, adjustTextareaHeight])

  useEffect(() => {
    window.addEventListener('resize', adjustTextareaHeight)
    return () => window.removeEventListener('resize', adjustTextareaHeight)
  }, [adjustTextareaHeight])

  // 移动端拖动条手势
  useEffect(() => {
    const el = handleRef.current
    if (!el) return
    const onTouchStart = (e: TouchEvent) => {
      dragTouchRef.current = { startY: e.touches[0].clientY, moved: false }
    }
    const onTouchMove = (e: TouchEvent) => {
      const dy = e.touches[0].clientY - dragTouchRef.current.startY
      if (Math.abs(dy) > 10) dragTouchRef.current.moved = true
      if (dy > 30) collapseComposer()
      if (dy < -30) expandComposer()
    }
    const onTouchEnd = () => {
      if (dragTouchRef.current.moved) {
        suppressHandleClickUntilRef.current = Date.now() + 500
      }
    }
    el.addEventListener('touchstart', onTouchStart, { passive: true })
    el.addEventListener('touchmove', onTouchMove, { passive: true })
    el.addEventListener('touchend', onTouchEnd)
    return () => {
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
    }
  }, [collapseComposer, expandComposer])

  const selectClass = 'px-3 py-1.5 rounded-xl border border-gray-200/60 dark:border-white/[0.08] bg-white/50 dark:bg-white/[0.03] hover:bg-white dark:hover:bg-white/[0.06] text-xs transition-all duration-200 shadow-sm'

  const getTouchDropIndex = (touch: React.Touch) => {
    const target = document
      .elementFromPoint(touch.clientX, touch.clientY)
      ?.closest<HTMLElement>('[data-input-image-index]')
    if (!target) return null
    const idx = Number(target.dataset.inputImageIndex)
    if (!Number.isInteger(idx)) return null
    const rect = getSafeBoundingClientRect(target)
    if (!rect) return null
    return touch.clientX < rect.left + rect.width / 2 ? idx : idx + 1
  }

  const normalizeImageDropIndex = (idx: number) => {
    const minIdx = maskTargetImage ? 1 : 0
    return Math.max(minIdx, Math.min(inputImages.length, idx))
  }

  const isBeforeMaskDropArea = (clientX: number) => {
    if (!maskTargetImage) return false
    const maskEl = document.querySelector<HTMLElement>('[data-input-image-index="0"]')
    if (!maskEl) return false
    const rect = getSafeBoundingClientRect(maskEl)
    if (!rect) return false
    return clientX < rect.left + rect.width / 2
  }

  const resetImageDrag = () => {
    setImageDragIndex(null)
    setImageDragOverIndex(null)
    imageDragIndexRef.current = null
    imageDragOverIndexRef.current = null
    imageTouchDragRef.current = { index: null, startX: 0, startY: 0, moved: false }
    setTouchDragPreview(null)
    imageDragPreviewRef.current?.remove()
    imageDragPreviewRef.current = null
    hideImageHint()
  }

  useEffect(() => {
    if (!touchDragPreview) return
    const previousOverflow = document.body.style.overflow
    const previousOverscroll = document.body.style.overscrollBehavior
    document.body.style.overflow = 'hidden'
    document.body.style.overscrollBehavior = 'none'
    return () => {
      document.body.style.overflow = previousOverflow
      document.body.style.overscrollBehavior = previousOverscroll
    }
  }, [touchDragPreview])

  const getDataTransferDragIndex = (e: React.DragEvent) => {
    const value = e.dataTransfer.getData('text/plain')
    const idx = Number(value)
    return Number.isInteger(idx) ? idx : null
  }

  const setImageDragTarget = (idx: number | null, clientX?: number) => {
    const fromIdx = imageDragIndexRef.current
    if (fromIdx !== null && maskTargetImage && (idx === 0 || (clientX != null && isBeforeMaskDropArea(clientX)))) {
      showImageHint(maskTargetImage.id)
      imageDragOverIndexRef.current = null
      setImageDragOverIndex(null)
      return
    }

    if (fromIdx !== null) hideImageHint()
    const normalizedIdx = idx == null ? null : normalizeImageDropIndex(idx)
    const isNoopTarget = fromIdx !== null && normalizedIdx !== null && (normalizedIdx === fromIdx || normalizedIdx === fromIdx + 1)
    const nextIdx = isNoopTarget ? null : normalizedIdx
    imageDragOverIndexRef.current = nextIdx
    setImageDragOverIndex(nextIdx)
  }

  const renderImageThumb = (img: (typeof inputImages)[number], idx: number) => {
    const isMaskTarget = maskDraft?.targetImageId === img.id
    const canEdit = !maskTargetImage || isMaskTarget
    const imageHintText = isMaskTarget ? '遮罩图必须为第一张图' : ''
    const displaySrc = isMaskTarget && maskPreviewUrl ? maskPreviewUrl : img.dataUrl
    const isImageDragging = imageDragIndex === idx
    const isLast = idx === inputImages.length - 1
    const showDropBefore = imageDragOverIndex === idx && imageDragIndex !== idx
    const showDropAfter = imageDragOverIndex === inputImages.length && isLast && imageDragIndex !== idx

    const handleDragStart = (e: React.DragEvent) => {
      if (isMaskTarget) {
        showImageHintUntilRelease(img.id)
        e.preventDefault()
        return
      }
      hideImageHint()
      imageDragIndexRef.current = idx
      setImageDragIndex(idx)
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', String(idx))
      const preview = document.createElement('div')
      preview.style.cssText = 'position:fixed;left:-1000px;top:-1000px;width:52px;height:52px;border-radius:12px;overflow:hidden;box-shadow:0 4px 12px rgba(0,0,0,0.25);'
      const previewImg = document.createElement('img')
      previewImg.src = displaySrc
      previewImg.style.cssText = 'width:52px;height:52px;object-fit:cover;display:block;'
      preview.appendChild(previewImg)
      document.body.appendChild(preview)
      imageDragPreviewRef.current = preview
      e.dataTransfer.setDragImage(preview, 26, 26)
    }

    const handleDragOver = (e: React.DragEvent) => {
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      const fromIdx = imageDragIndexRef.current
      if (fromIdx === null || fromIdx === idx) return
      const rect = getSafeBoundingClientRect(e.currentTarget)
      if (!rect) return
      setImageDragTarget(e.clientX < rect.left + rect.width / 2 ? idx : idx + 1, e.clientX)
    }

    const handleDrop = (e: React.DragEvent) => {
      e.preventDefault()
      const fromIdx = imageDragIndexRef.current ?? getDataTransferDragIndex(e)
      const toIdx = imageDragOverIndexRef.current
      if (fromIdx !== null && toIdx !== null) {
        moveInputImage(fromIdx, toIdx)
      }
      resetImageDrag()
    }

    const handleTouchStart = (e: React.TouchEvent) => {
      if (isMaskTarget) {
        const touch = e.touches[0]
        imageTouchDragRef.current = { index: idx, startX: touch.clientX, startY: touch.clientY, moved: false }
        return
      }
      const touch = e.touches[0]
      imageDragIndexRef.current = idx
      imageTouchDragRef.current = { index: idx, startX: touch.clientX, startY: touch.clientY, moved: false }
      setTouchDragPreview(null)
    }

    const handleTouchMove = (e: React.TouchEvent) => {
      const touch = e.touches[0]
      const touchDrag = imageTouchDragRef.current
      if (touchDrag.index === null) return

      if (isMaskTarget) {
        if (Math.abs(touch.clientX - touchDrag.startX) > 6 || Math.abs(touch.clientY - touchDrag.startY) > 6) {
          e.preventDefault()
          showImageHintUntilRelease(img.id)
        }
        return
      }

      touchDrag.moved = true
      clearImageHintTimer()
      setImageHintId(null)
      suppressImageClickRef.current = true
      e.preventDefault()
      setImageDragIndex(touchDrag.index)
      setTouchDragPreview({ src: displaySrc, x: touch.clientX, y: touch.clientY })
      const dropIndex = getTouchDropIndex(touch)
      setImageDragTarget(dropIndex, touch.clientX)
    }

    const handleTouchEnd = (e: React.TouchEvent) => {
      const touchDrag = imageTouchDragRef.current
      clearImageHintTimer()
      if (touchDrag.index !== null && imageDragOverIndexRef.current !== null) {
        e.preventDefault()
        moveInputImage(touchDrag.index, imageDragOverIndexRef.current)
        window.setTimeout(() => {
          suppressImageClickRef.current = false
        }, 0)
      }
      resetImageDrag()
      hideLockedImageHint()
    }

    const handleTouchCancel = () => {
      suppressImageClickRef.current = false
      hideLockedImageHint()
      resetImageDrag()
    }

    return (
      <div
        key={img.id}
        data-input-image-index={idx}
        className={`relative group inline-block h-[52px] w-[52px] shrink-0 self-start transition-opacity ${isImageDragging ? 'opacity-40' : ''}`}
        style={{ touchAction: isMaskTarget ? 'auto' : 'none' }}
        draggable={!isMobile}
        onMouseLeave={hideImageHint}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        onDragEnd={resetImageDrag}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
        onContextMenu={(e) => {
          e.preventDefault()
          const el = textareaRef.current
          const cursor = el ? getContentEditableCursor(el) : prompt.length
          if (el) {
            el.focus()
            setContentEditableCursor(el, cursor)
            if (document.execCommand('insertHTML', false, getMentionTagHtml(getImageMentionLabel(idx)))) {
              syncPromptFromContentEditable()
              return
            }
          }
          const next = insertImageMentionAtVisibleRange(prompt, cursor, cursor, idx)
          isUserInputRef.current = false
          setPrompt(next.prompt)
          window.setTimeout(() => {
            if (textareaRef.current) {
              textareaRef.current.focus()
              setContentEditableCursor(textareaRef.current, next.cursor)
            }
          }, 0)
        }}
      >
        <ButtonTooltip
          visible={imageHintId === img.id && Boolean(imageHintText) && (!isMobile || isMaskTarget)}
          text={imageHintText}
        />
        {showDropBefore && (
          <div className="absolute -left-[5px] top-0 bottom-0 w-[2px] bg-blue-500 rounded-full z-40 shadow-sm pointer-events-none" />
        )}
        {showDropAfter && (
          <div className="absolute -right-[5px] top-0 bottom-0 w-[2px] bg-blue-500 rounded-full z-40 shadow-sm pointer-events-none" />
        )}
        <div
          data-image-id={img.id}
          data-image-src={displaySrc}
          className={`relative w-[52px] h-[52px] rounded-xl overflow-hidden shadow-sm cursor-grab active:cursor-grabbing select-none ${
            isMaskTarget
              ? 'border-2 border-blue-500'
              : 'border border-gray-200 dark:border-white/[0.08]'
          }`}
          onClick={() => {
            if (suppressImageClickRef.current) return
            if (isMaskTarget) {
              setMaskEditorImageId(img.id)
              return
            }
            if (maskTargetImage && !maskConflictNoticeShownRef.current) {
              maskConflictNoticeShownRef.current = true
              showToast('只能有一张遮罩图', 'info')
            }
            setLightboxImageId(img.id, inputImages.map((i) => i.id))
          }}
        >
          {displaySrc && (
            <div className="h-full w-full overflow-hidden rounded-xl">
              <img
                src={displaySrc}
                className="w-full h-full object-cover hover:opacity-90 transition-opacity pointer-events-none"
                alt=""
              />
            </div>
          )}
          {isMaskTarget && (
            <span className="absolute left-1 top-1 rounded bg-blue-500/90 px-1.5 py-0.5 text-[8px] leading-none text-white font-bold tracking-wider backdrop-blur-sm z-10 pointer-events-none">
              MASK
            </span>
          )}
          <span className="absolute bottom-1 left-1 flex h-4 w-4 items-center justify-center rounded-full bg-black/55 text-[9px] font-semibold text-white backdrop-blur-sm z-10 pointer-events-none">
            {idx + 1}
          </span>
          {canEdit && (
            <button 
              className="absolute inset-0 w-full h-full bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center cursor-pointer z-20 focus:outline-none border-none"
              onClick={(e) => {
                e.stopPropagation()
                handleEditReferenceImage(img, idx, isMaskTarget)
              }}
              title={isMaskTarget ? "编辑遮罩" : "编辑"}
            >
              <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
              </svg>
            </button>
          )}
        </div>
        {!isMaskTarget && (
          <span
            className="absolute right-0 top-0 flex h-5 w-5 translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-red-500 text-white opacity-0 shadow-md transition-opacity hover:bg-red-600 group-hover:opacity-100 z-30"
            onClick={(e) => {
              e.stopPropagation()
              removeInputImage(idx)
            }}
          >
            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </span>
        )}
      </div>
    )
  }

  const renderClearAllButton = () => (
    <button
      onClick={() =>
        setConfirmDialog({
          title: maskTargetImage ? '清空全部输入图' : '清空参考图',
          message: maskTargetImage
            ? `确定要清空遮罩主图、${referenceImages.length} 张参考图和当前遮罩吗？`
            : `确定要清空全部 ${inputImages.length} 张参考图吗？`,
          action: () => clearInputImages(),
        })
      }
      className="w-[52px] h-[52px] rounded-xl border border-dashed border-gray-300 dark:border-white/[0.08] flex flex-col items-center justify-center gap-0.5 text-gray-400 dark:text-gray-500 hover:text-red-500 hover:border-red-300 hover:bg-red-50/50 dark:hover:bg-red-950/30 transition-all cursor-pointer flex-shrink-0"
      title={maskTargetImage ? '清空遮罩主图、参考图和遮罩' : '清空全部参考图'}
    >
      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
      </svg>
      <span className="text-[8px] leading-none">{maskTargetImage ? '清空全部' : '清空'}</span>
    </button>
  )

  const canCompressReferences = inputImages.some(image =>
    image.id !== maskDraft?.targetImageId && canCompressReferenceSource(image.dataUrl),
  )

  const compressReferences = async () => {
    if (compressingReferences) return
    const draft = useStore.getState()
    const matchesDraft = (current: typeof draft) => current.appMode === draft.appMode
      && current.activeAgentConversationId === draft.activeAgentConversationId
      && current.inputImages === draft.inputImages && current.maskDraft === draft.maskDraft
    const files = new Map<string, File>()
    setCompressingReferences(true)
    try {
      for (const image of draft.inputImages) {
        if (image.id === draft.maskDraft?.targetImageId || !canCompressReferenceSource(image.dataUrl)) continue
        const source = await toApiInputImageDataUrl(image.dataUrl)
        const file = await compressReferenceImage(await dataUrlToBlob(source), draft.inputImages.length)
        if (file) files.set(image.id, file)
      }
      if (!matchesDraft(useStore.getState())) {
        showToast('参考图草稿已变化，请重新压缩', 'info')
        return
      }
      if (files.size === 0) {
        showToast('当前参考图无需压缩，或无法进一步缩小', 'info')
        return
      }
      const replacements = new Map<string, (typeof inputImages)[number]>()
      for (const [id, file] of files) {
        const replacement = await createInputImageFromFile(file, { archive: false })
        if (replacement) replacements.set(id, replacement)
      }
      const current = useStore.getState()
      if (!matchesDraft(current)) {
        showToast('参考图草稿已变化，请重新压缩', 'info')
        return
      }
      current.setInputImages(draft.inputImages.map(image => replacements.get(image.id) ?? image), {
        equivalentImageIds: Object.fromEntries([...replacements].map(([id, image]) => [id, image.id])),
      })
      showToast(`已压缩 ${replacements.size} 张参考图`, 'success')
    } catch {
      showToast('参考图压缩失败，请检查图片文件后重试', 'error')
    } finally {
      setCompressingReferences(false)
    }
  }

  const renderImageThumbs = () => {
    return (
      <div ref={imagesRef}>
        <div className="grid grid-cols-[repeat(auto-fill,52px)] justify-between gap-x-2 gap-y-3 mb-3">
          {inputImages.map((img, idx) => renderImageThumb(img, idx))}
          {canCompressReferences ? (
            <div role="group" aria-label="参考图操作" className="col-span-2 flex items-center gap-2">
              <CompressReferenceImagesButton variant="tile" busy={compressingReferences} onClick={() => { void compressReferences() }} />
              {renderClearAllButton()}
            </div>
          ) : renderClearAllButton()}
        </div>
        {touchDragPreview?.src && createPortal(
          <div
            className="fixed z-[140] h-[52px] w-[52px] overflow-hidden rounded-xl shadow-xl pointer-events-none opacity-90"
            style={{ left: touchDragPreview.x, top: touchDragPreview.y, transform: 'translate(-50%, -50%)' }}
          >
            <img src={touchDragPreview.src} className="h-full w-full object-cover" alt="" />
          </div>,
          document.body,
        )}
      </div>
    )
  }

  const renderParams = (cols: string, mobile = false) => (
    <div className={`input-bar-params grid min-w-0 ${cols} gap-2 text-xs flex-1`} data-param-layout={mobile ? 'mobile' : 'desktop'}>
      {appMode === 'gallery' && (
        <label data-param="model" className={'flex min-w-0 flex-col gap-0.5' + (mobile ? ' col-span-2' : '')}>
          <span className="text-gray-400 dark:text-gray-500 ml-1">模型</span>
          <ImageModelPicker
            value={galleryModel}
            imageSize={pickerImageSize}
            memoryScope="gallery"
            onChange={(model) => {
              const nextModel = String(model)
              if (activeProfile.provider === 'openai' && activeProfile.apiMode === 'responses' && /^gpt-image-/i.test(nextModel)) {
                const nextProfiles = effectiveSettings.profiles.map((profile) => profile.id === activeProfile.id ? { ...profile, imageGenerationModel: nextModel } : profile)
                const nextSettings = normalizeSettings({ ...effectiveSettings, profiles: nextProfiles })
                const nextParams = normalizeParamsForSettings(params, nextSettings, { hasInputImages: inputImages.length > 0 })
                setSettings({ profiles: nextProfiles })
                const patch = getChangedParams(params, nextParams)
                if (Object.keys(patch).length) setParams(patch)
                return
              }
              const nextRoute = getBananaModelRoute(nextModel)
              const nextApiMode = nextRoute === 'openai-responses' ? 'responses' : 'images'
              const nextSettings = normalizeSettings({ ...settings, model: nextModel, apiMode: nextApiMode,
                profiles: settings.profiles.map(profile => profile.id === settings.activeProfileId ? { ...profile, model: nextModel, apiMode: nextApiMode } : profile),
              })
              const nextParams = normalizeParamsForSettings(params, nextSettings, { hasInputImages: inputImages.length > 0 })
              setSettings({ model: nextModel, apiMode: nextApiMode })
              const patch = getChangedParams(params, nextParams)
              if (Object.keys(patch).length) setParams(patch)
            }}
            className={selectClass}
          />
        </label>
      )}
      {appMode === 'agent' && (
        <label data-param="model" className={'flex min-w-0 flex-col gap-0.5' + (mobile ? ' col-span-2' : '')}>
          <span className="text-gray-400 dark:text-gray-500 ml-1">模型</span>
          <ImageModelPicker
            value={agentImageModel}
            imageSize={pickerImageSize}
            memoryScope="agent"
            onChange={(model) => {
              const nextModel = normalizeBananaModelId(String(model))
              setSettings({ agentImageModel: nextModel })
            }}
            className={selectClass}
          />
        </label>
      )}
      {usesMidjourneyControls ? (
        <>
          <label className="flex flex-col gap-0.5">
            <span className="text-gray-400 dark:text-gray-500 ml-1">比例</span>
            <Select value={params.size} onChange={(value) => setParams({ size: String(value) })}
              options={getMidjourneyRatios(activeImageModel).map(value => ({ label: value, value }))} className={selectClass} />
          </label>
          <label className="flex flex-col gap-0.5" data-param="midjourney-version">
            <span className="text-gray-400 dark:text-gray-500 ml-1">版本</span>
            <Select value={isFixedMidjourneyVersion(activeImageModel) ? 'mj:8.2' : params.midjourneyNijiVersion ? `niji:${params.midjourneyNijiVersion}` : `mj:${params.midjourneyVersion ?? '8.2'}`}
              onChange={(value) => setParams(midjourneyVersionSelection(String(value)))}
              disabled={isFixedMidjourneyVersion(activeImageModel)}
              triggerTitle={isFixedMidjourneyVersion(activeImageModel) ? '该线路固定 Midjourney 8.2' : undefined}
              options={getMidjourneyVersionOptions(activeImageModel)} className={selectClass} />
          </label>
        </>
      ) : usesSeedream55Controls ? (
        <>
          <label className="flex flex-col gap-0.5">
            <span className="text-gray-400 dark:text-gray-500 ml-1">比例</span>
            <Select value={seedream55Size.ratio} onChange={value => setParams({ size: usesSeedream55Visionary ? String(value) : getSeedream55Size(seedream55Size.resolution, String(value)) })}
              options={[
                ...SEEDREAM_55_RATIOS.map(value => ({ label: value === 'auto' ? '自动' : value, value })),
                ...(!SEEDREAM_55_RATIOS.some(ratio => ratio === seedream55Size.ratio) ? [{ label: seedream55Size.ratio, value: seedream55Size.ratio }] : []),
              ]} className={selectClass} />
          </label>
          <label className="flex flex-col gap-0.5">
            <span className="text-gray-400 dark:text-gray-500 ml-1">清晰度</span>
            <Select value={seedream55Size.resolution} onChange={value => setParams(usesSeedream55Visionary ? { seedreamResolution: String(value) as '1K' | '2K' } : { size: getSeedream55Size(String(value) as Seedream55Size, seedream55Size.ratio) })}
              options={(usesSeedream55Visionary ? SEEDREAM_55_VISIONARY_SIZES : SEEDREAM_55_SIZES).map(value => ({ label: value, value }))} className={selectClass} />
          </label>
        </>
      ) : usesGeminiParamControls ? (
        <>
          <label className="flex flex-col gap-0.5">
            <span className="text-gray-400 dark:text-gray-500 ml-1">比例</span>
            <Select
              value={geminiAspectRatio}
              onChange={(val) => {
                const nextAspectRatio = String(val) as GeminiAspectRatio
                const nextOutputPixels = getGeminiOutputPixels(nextAspectRatio, geminiImageSize)
                setParams({
                  size: nextOutputPixels,
                  geminiAspectRatio: nextAspectRatio,
                  geminiImageSize,
                  geminiOutputPixels: nextOutputPixels,
                })
              }}
              options={geminiRatioOptions}
              className={selectClass}
            />
          </label>
          <label className="flex flex-col gap-0.5">
            <span className="text-gray-400 dark:text-gray-500 ml-1">图片尺寸</span>
            <Select
              value={geminiImageSize}
              onChange={(val) => {
                const nextImageSize = String(val) as GeminiImageSize
                const nextOutputPixels = getGeminiOutputPixels(geminiAspectRatio, nextImageSize)
                setParams({
                  size: nextOutputPixels,
                  geminiAspectRatio,
                  geminiImageSize: nextImageSize,
                  geminiOutputPixels: nextOutputPixels,
                  ...(usesNanoBanana3Controls && (nextImageSize === '8K' || geminiImageSize === '8K')
                    ? { nanoBanana3LayerDecomposition: false }
                    : {}),
                })
              }}
              options={geminiImageSizeOptions}
              className={selectClass}
              menuClassName="min-w-max"
              truncateOptionLabel={false}
            />
          </label>
          {usesNanoBanana3Controls && (
            <>
              <div data-param="nano-banana-3-features" aria-label="第二行功能区" className="order-2 col-span-full grid min-w-0 grid-cols-2 items-center justify-items-center gap-2 sm:grid-cols-4">
                <label data-param="nano-banana-3-thinking" className="flex min-w-0 flex-row items-center justify-center gap-1" title="生成图像前的推理强度。推理更强时通常会多花一些时间。">
                  <span className="shrink-0 text-gray-400 dark:text-gray-500">Thinking</span>
                  <div className="w-24 shrink-0">
                    <Select
                      value={params.nanoBanana3ThinkingLevel ?? 'OFF'}
                      onChange={(value) => setParams({ nanoBanana3ThinkingLevel: value === 'OFF' ? undefined : value as 'LOW' | 'MEDIUM' | 'HIGH' })}
                      options={[
                        { label: '关闭', value: 'OFF' },
                        { label: 'LOW', value: 'LOW' },
                        { label: 'MEDIUM', value: 'MEDIUM' },
                        { label: 'HIGH', value: 'HIGH' },
                      ]}
                      triggerTitle="生成图像前的推理强度。推理更强时通常会多花一些时间。"
                      className={selectClass}
                    />
                  </div>
                </label>
                <div className="flex min-w-0 items-center justify-center" title="允许模型使用 Google 搜索实时信息，可能产生额外搜索费用。">
                  <Checkbox
                    label="Google Search"
                    aria-label="Google Search"
                    title="允许模型使用 Google 搜索实时信息，可能产生额外搜索费用。"
                    checked={params.nanoBanana3GoogleSearch === true}
                    onChange={(checked) => setParams({ nanoBanana3GoogleSearch: checked })}
                    className="min-h-8 min-w-0 px-1"
                  />
                </div>
                <div className="flex min-w-0 items-center justify-center" title="生成带透明 Alpha 通道的图片背景。">
                  <Checkbox
                    label="透明背景"
                    aria-label="透明背景"
                    title="生成带透明 Alpha 通道的图片背景。"
                    checked={params.nanoBanana3TransparentBackground === true}
                    onChange={(checked) => setParams({ nanoBanana3TransparentBackground: checked })}
                    className="min-h-8 min-w-0 px-1"
                  />
                </div>
                <div className="flex min-w-0 flex-col items-center justify-center" title={`输出可以分别编辑的位图图层。${nanoBanana3LayerDecompositionHint} 8K 分辨率不支持分层。`}>
                  <Checkbox
                    label="位图分层"
                    aria-label="位图分层"
                    checked={geminiImageSize !== '8K' && params.nanoBanana3LayerDecomposition === true}
                    disabled={geminiImageSize === '8K'}
                    title={geminiImageSize === '8K'
                      ? `8K 不支持位图分层。${nanoBanana3LayerDecompositionHint}`
                      : nanoBanana3LayerDecompositionHint}
                    onChange={(checked) => setParams({ nanoBanana3LayerDecomposition: checked })}
                    className="min-h-8 min-w-0 px-1"
                  />
                  {geminiImageSize === '8K' && (
                    <span className="pl-1 text-[10px] leading-3 text-gray-500 dark:text-gray-400">8K 不支持位图分层</span>
                  )}
                </div>
              </div>
            </>
          )}
        </>
      ) : (
        <>
          <label
            className="relative flex flex-col gap-0.5"
            onMouseEnter={sizeHint.show}
            onMouseLeave={sizeHint.hide}
            onTouchStart={sizeHint.startTouch}
            onTouchEnd={sizeHint.clearTimer}
            onTouchCancel={sizeHint.hide}
            onClick={sizeHint.show}
          >
            <span className="text-gray-400 dark:text-gray-500 ml-1">尺寸</span>
            <button
              type="button"
              onClick={() => { dismissAllTooltips(); setShowSizePicker(true) }}
              className="whitespace-nowrap px-3 py-1.5 rounded-xl border border-gray-200/60 dark:border-white/[0.08] bg-white/50 dark:bg-white/[0.03] hover:bg-white dark:hover:bg-white/[0.06] focus:outline-none text-xs text-left transition-all duration-200 shadow-sm font-mono"
              title="Select size"
            >
              {displaySize}
            </button>
            <ButtonTooltip
              visible={isFalTextToImage && sizeHint.visible}
              text={<>fal.ai text-to-image does not support <code className="rounded bg-white/10 px-1 py-0.5 font-mono">auto</code></>}
            />
          </label>
          <label
            className="relative flex flex-col gap-0.5"
            onMouseEnter={qualityHint.show}
            onMouseLeave={qualityHint.hide}
            onTouchStart={qualityHint.startTouch}
            onTouchEnd={qualityHint.clearTimer}
            onTouchCancel={qualityHint.hide}
            onClick={qualityHint.show}
          >
            <span className="text-gray-400 dark:text-gray-500 ml-1">质量</span>
            <Select
              value={settings.codexCli ? 'auto' : isFalProvider && params.quality === 'auto' ? 'high' : params.quality}
              onChange={(val) => {
                if (!settings.codexCli) setParams({ quality: val as any })
              }}
              options={qualityOptions}
              disabled={settings.codexCli}
              className={settings.codexCli
                ? 'px-3 py-1.5 rounded-xl border border-gray-200/60 dark:border-white/[0.08] bg-gray-100/50 dark:bg-white/[0.05] opacity-50 cursor-not-allowed text-xs transition-all duration-200 shadow-sm'
                : selectClass}
            />
            <ButtonTooltip
              visible={(settings.codexCli || isFalProvider) && qualityHint.visible}
              text={isFalProvider ? <>fal.ai does not support <code className="rounded bg-white/10 px-1 py-0.5 font-mono">auto</code> quality</> : 'Codex CLI does not support quality'}
            />
          </label>
          {showTransparentOutputControl && (
            <label className="flex flex-col gap-0.5">
              <span className="text-gray-400 dark:text-gray-500 ml-1">透明背景</span>
              <Select
                value={transparentOutputEnabled ? 'on' : 'off'}
                onChange={(val) => {
                  setParams({ transparent_output: val === 'on', output_compression: null })
                }}
                options={[
                  { label: 'false', value: 'off' },
                  { label: 'true', value: 'on' },
                ]}
                className={selectClass}
              />
            </label>
          )}
        </>
      )}
      <label
        className={`relative flex flex-col gap-0.5 ${usesNanoBanana3Controls ? 'order-1' : ''}`}
        onMouseEnter={showAgentNHint}
        onMouseLeave={hideNLimitHint}
        onTouchStart={startAgentNHintTouch}
        onTouchEnd={clearAgentNHintTouchTimer}
        onTouchCancel={() => {
          clearAgentNHintTouchTimer()
          hideNLimitHint()
        }}
        onClick={showAgentNHint}
      >
        <span className="text-gray-400 dark:text-gray-500 ml-1">{usesMidjourneyControls ? '生成组数/次数' : '数量'}</span>
        <input
          value={agentAutoImageCount ? 'auto' : nInput}
          title={usesMidjourneyControls ? `${getBananaModelCreditLabel(activeImageModel)}；一组为一次生成，通常返回 4 张单图，完整保留全部结果` : undefined}
          onChange={(e) => handleNInputChange(e.target.value)}
          onFocus={() => setNInputFocused(true)}
          onBlur={() => {
            setNInputFocused(false)
            commitN()
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') {
              handleNLimitIncreaseAttempt(() => e.preventDefault())
            }
          }}
          onWheel={(e) => {
            if (e.deltaY < 0) {
              handleNLimitIncreaseAttempt(() => e.preventDefault())
            }
          }}
          disabled={agentAutoImageCount}
          type={agentAutoImageCount ? 'text' : 'number'}
          min={agentAutoImageCount ? undefined : 1}
          max={agentAutoImageCount ? undefined : outputImageLimit}
          className={`min-w-0 w-full px-3 py-1.5 rounded-xl border border-gray-200/60 dark:border-white/[0.08] focus:outline-none text-xs transition-all duration-200 shadow-sm ${
            agentAutoImageCount
              ? 'bg-gray-100/50 dark:bg-white/[0.05] opacity-50 cursor-not-allowed'
              : 'bg-white/50 dark:bg-white/[0.03]'
          }`}
        />
        <ButtonTooltip visible={nLimitHint.visible} text={nLimitHintText} />
        <ButtonTooltip visible={streamConcurrentByN && !nLimitHint.visible} text="When count is greater than 1, generation is split into parallel single-image requests." />
      </label>
      {!usesGeminiParamControls && !usesMidjourneyControls && !usesSeedream55Controls && (
        <ImageOutputOptions
          profile={getActiveApiProfile(paramsNormalizationSettings)}
          params={params}
          onChange={setParams}
          agent={appMode === 'agent'}
          hasInputImages={inputImages.length > 0}
        />
      )}
    </div>
  )

  return (
    <>
      {/* 全屏拖拽遮罩 */}
      {isDragging && (
        <div className="fixed inset-0 z-[100] bg-white/60 dark:bg-gray-900/60 backdrop-blur-md flex flex-col items-center justify-center pointer-events-none">
          <div className="flex flex-col items-center gap-4 p-8 rounded-3xl">
            <div className={`w-20 h-20 rounded-full border-2 border-dashed flex items-center justify-center ${
              atImageLimit ? 'bg-red-50 dark:bg-red-500/10 border-red-300' : 'bg-blue-50 dark:bg-blue-500/10 border-blue-400'
            }`}>
              {atImageLimit ? (
                <svg className="w-10 h-10 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
                </svg>
              ) : (
                <svg className="w-10 h-10 text-blue-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
              )}
            </div>
            <div className="text-center">
              {atImageLimit ? (
                <>
                  <p className="text-lg font-semibold text-red-500">已达上限 {referenceImageLimit} 张</p>
                  <p className="text-sm text-gray-400 mt-1">请先移除部分参考图后再添加</p>
                </>
              ) : (
                <>
                  <p className="text-lg font-semibold text-gray-700 dark:text-gray-200">释放以上传图片</p>
                  <p className="text-sm text-gray-400 mt-1">支持 JPG、PNG、WebP 等格式</p>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {showSizePicker && !usesGeminiParamControls && !usesSeedream55Controls && (
        <SizePickerModal
          currentSize={sizeForControls}
          supportedTiers={supportedSizeTiers}
          onSelect={(size) => setParams({ size })}
          onClose={() => setShowSizePicker(false)}
          allowAuto={!isFalTextToImage && !hasSingleSizeTier}
        />
      )}

      <div
        ref={inputBarRef}
        data-input-bar
        data-aap-agent-composer={portalManaged && appMode === 'agent' || undefined}
        data-composer-state={isComposerCollapsed ? 'collapsed' : 'expanded'}
        className="fixed bottom-4 sm:bottom-6 left-1/2 -translate-x-1/2 z-30 w-full max-w-4xl px-3 sm:px-4 transition-all duration-300"
      >
        {selectedTaskIds.length > 0 && (
          <div className="flex justify-center mb-3">
            <div role="toolbar" aria-label={`批量操作，已选择 ${selectedTaskIds.length} 条记录`} className="bg-white/90 dark:bg-gray-800/90 backdrop-blur shadow-[0_8px_30px_rgb(0,0,0,0.12)] dark:shadow-lg rounded-full flex items-center p-1 border border-gray-200/50 dark:border-white/10 pointer-events-auto">
              <span className="pl-3 pr-1 text-xs whitespace-nowrap text-gray-600 dark:text-gray-300">已选 {selectedTaskIds.length} 条</span>
              <button
                onClick={clearSelection}
                className="p-2 text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white transition-colors"
                title="取消选择"
                aria-label="取消选择"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
              <div className="w-px h-5 bg-gray-200 dark:bg-white/20 mx-1"></div>
              <button
                onClick={handleSelectAllToggle}
                className="p-2 text-blue-500 dark:text-blue-400 hover:text-blue-600 dark:hover:text-blue-300 transition-colors"
                title={allVisibleSelected ? "取消全选" : "全选当前可见"}
                aria-label={allVisibleSelected ? "取消全选" : "全选当前可见"}
              >
                {allVisibleSelected ? (
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                    <path d="M9 12l2 2 4-4" />
                  </svg>
                ) : (
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                    <path strokeDasharray="4 4" d="M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2z" />
                  </svg>
                )}
              </button>
              <div className="w-px h-5 bg-gray-200 dark:bg-white/20 mx-1"></div>
              <button
                onClick={handleToggleFavorite}
                className="p-2 text-yellow-500 dark:text-yellow-400 hover:text-yellow-600 dark:hover:text-yellow-300 transition-colors"
                title="收藏/取消收藏"
                aria-label="收藏或取消收藏选中记录"
              >
                {selectedTaskIds.length > 0 && selectedTaskIds.every((id) => tasks.find((t) => t.id === id)?.isFavorite) ? (
                  <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
                  </svg>
                ) : (
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                  </svg>
                )}
              </button>
              <div className="w-px h-5 bg-gray-200 dark:bg-white/20 mx-1"></div>
              <button
                onClick={handleDownloadSelected}
                className="p-2 text-green-500 dark:text-green-400 hover:text-green-600 dark:hover:text-green-300 transition-colors disabled:opacity-30"
                title="批量下载"
                aria-label={`批量下载 ${selectedImageCount} 张图片`}
                disabled={!selectedImageCount}
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
              </button>
              <div className="w-px h-5 bg-gray-200 dark:bg-white/20 mx-1"></div>
              <button
                onClick={handleDeleteSelected}
                className="p-2 text-red-500 dark:text-red-400 hover:text-red-600 dark:hover:text-red-300 transition-colors"
                title="删除选中"
                aria-label={`删除选中的 ${selectedTaskIds.length} 条记录`}
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
              </button>
            </div>
          </div>
        )}
        <div
          id="image-generation-composer"
          ref={composerRef}
          aria-hidden={inputBarPresentation.composerAriaHidden}
          inert={inputBarPresentation.composerInert}
          className="input-bar-composer"
        >
        <div ref={cardRef} className="input-bar-card bg-white/70 dark:bg-gray-900/70 backdrop-blur-2xl border border-white/50 dark:border-white/[0.08] shadow-[0_8px_30px_rgb(0,0,0,0.08)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.3)] rounded-2xl sm:rounded-3xl p-3 sm:p-4 ring-1 ring-black/5 dark:ring-white/10">
          <button
            ref={collapseButtonRef}
            type="button"
            onClick={collapseComposer}
            className={`input-bar-collapse-button hidden sm:flex${portalManaged ? ' composer-disclosure-cue input-bar-collapse-labeled' : ''}`}
            aria-label="收起输入框"
            aria-controls="image-generation-composer"
            aria-expanded={inputBarPresentation.collapseAriaExpanded}
            title="收起输入框"
          >
            <ChevronDownIcon className="h-4 w-4" />
            {portalManaged && <span>收起输入框</span>}
          </button>

          {appMode === 'agent' && !textOnly && (toolSelected || (toolAvailable && !activeAgentConversation?.rounds.length)) && (
            <div data-agent-tool-billing className="mb-2 flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={toolBilling !== 'legacy'} disabled={toolBilling === 'loading' || activeAgentIsRunning}
                  onChange={event => { if (event.target.checked) void selectToolAccount(); else setToolBilling('legacy') }} />
                生图工具使用工作台账户
              </label>
              {toolSelected && <select aria-label="工作台扣费范围" value={unifiedMode ? 'all' : 'image'}
                disabled={requiresTool || toolBilling === 'loading' || activeAgentIsRunning}
                className="bg-transparent dark:bg-gray-900"
                onChange={event => {
                  const all = event.target.value === 'all'
                  setUnified(all)
                  void selectToolAccount(all)
                }}>
                <option value="image">仅生图</option>
                <option value="all">文字、标题和生图</option>
              </select>}
              <span aria-live="polite">{toolChoice ? unifiedMode ? `统一从 ${toolChoice.mask} 扣费，可多次调用。联网搜索关闭。` : `生图从 ${toolChoice.mask} 扣费，可多次调用。文字、标题和搜索仍用原配置。`
                : !toolAvailable ? '请切换到支持工作台生图的本站模型。'
                : toolBilling === 'loading' ? '正在核对连接…'
                : toolSelected ? '请重新选择工作台生图账户。' : '文字和生图可分别扣费。'}</span>
              {toolSelected && toolAvailable && toolBilling !== 'loading' &&
                <button type="button" className="text-blue-500" disabled={activeAgentIsRunning} onClick={() => void selectToolAccount()}>选择生图账户</button>}
            </div>
          )}
          {(showImageAccount || showAgentAccount) && (
            <div data-image-billing={showImageAccount || undefined} data-agent-billing={showAgentAccount || undefined}
              className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 pr-10 text-xs text-gray-600 dark:text-gray-300">
              <label className="flex cursor-pointer items-center gap-1.5">
                <input type="checkbox" checked={usingAccount} disabled={billing === 'loading' || toolSelected}
                  onChange={event => { if (event.target.checked) void selectBilling(); else setBilling('legacy') }} />
                使用工作台密钥{showAgentAccount && '（纯文本）'}
              </label>
              {textOnly && (
                <select aria-label="工作台文本模型" value={settings.agentTextModel}
                  className="rounded-lg border border-gray-300 bg-transparent px-2 py-1 dark:border-white/20"
                  onChange={event => useStore.getState().setSettings({ agentTextModel: event.target.value as AgentTextModel })}>
                  {AGENT_TEXT_MODELS.map(item => <option key={item.model} value={item.model}>{item.label}</option>)}
                </select>
              )}
              <span aria-live="polite">{toolSelected ? (unifiedMode ? settings.agentTextModel : currentActiveProfile.apiKey ? '文字使用设置中的 API 配置' : '请先在设置中配置文字请求的密钥') :
                chosen ? showAgentAccount ? `账户 ${chosen.mask} 扣费 · 发送当前分支文本，不生图、不联网搜索` : `本站生图将从账户 ${chosen.mask} 扣费` :
                billing === 'legacy' ? (textOnly ? '请重新选择工作台账户后继续对话' : '当前使用设置中的 API 配置') : billing === 'loading' ? '正在核对连接…' :
                billing === 'missing' ? '请先在工作台连接中验证并保存密钥' : '模型已变更，请重新选择'}</span>
              {usingAccount && billing !== 'loading' && <button type="button" className="text-blue-500" onClick={selectBilling}>重新选择</button>}
            </div>
          )}
          {/* 移动端拖动条 */}
          <button
            ref={(node) => {
              handleRef.current = node
              mobileCollapseButtonRef.current = node
            }}
            type="button"
            className={`sm:hidden flex justify-center pt-0.5 pb-2 -mt-1 cursor-pointer touch-none${portalManaged ? ' composer-disclosure-cue input-bar-mobile-collapse' : ''}`}
            onClick={() => {
              if (Date.now() < suppressHandleClickUntilRef.current) {
                suppressHandleClickUntilRef.current = 0
                return
              }
              collapseComposer()
            }}
            aria-label="收起输入框"
            aria-controls="image-generation-composer"
            aria-expanded={inputBarPresentation.collapseAriaExpanded}
          >
            {portalManaged ? <><ChevronDownIcon className="h-4 w-4" /><span>收起输入框</span></> : <div className="w-10 h-1 rounded-full bg-gray-300 dark:bg-white/[0.06] transition-transform duration-200" />}
          </button>

          {/* 输入图片行 */}
          <div className={portalManaged && appMode === 'agent' ? 'aap-agent-composer-scroll' : undefined}>
          {appMode === 'agent' && window.__AAP__?.baseUrl && <div className="flex flex-wrap items-center gap-2"><AgentInputOptions /><button type="button" onClick={() => { void pickStudioAssets().catch(() => showToast('素材暂未添加，请重试', 'error')) }} className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs text-gray-600 hover:bg-gray-100 dark:border-white/10 dark:text-gray-300 dark:hover:bg-white/5">从素材库选择</button></div>}
          {inputImages.length > 0 && renderImageThumbs()}
          {!textOnly && usesMidjourneyControls && (
            <p className="mb-2 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
              Midjourney 参考图会在生成时上传至 Uguu，链接可公开访问，约 3 小时后过期。本地原图保留，每次新建任务重新上传。
            </p>
          )}

          {/* 输入框 */}
          <div className="relative grid">
            {!textOnly && showAtImageMenu && (
              <div style={portalManaged && appMode === 'agent' ? undefined : { left: `${menuLeft}px` }} className={`${portalManaged && appMode === 'agent' ? 'relative col-start-1 row-start-2 mt-2 w-full' : 'absolute bottom-full mb-2 w-64'} z-50 overflow-hidden rounded-2xl border border-gray-200/70 bg-white/95 p-1.5 shadow-xl ring-1 ring-black/5 backdrop-blur-xl dark:border-white/[0.08] dark:bg-gray-900/95 dark:ring-white/10`}>
                <div className="px-2 pb-1 pt-0.5 text-[11px] text-gray-400 dark:text-gray-500">选择图片引用</div>
                <div className="max-h-56 overflow-y-auto custom-scrollbar">
                  {atImageOptions.map((option, optionIndex) => (
                    <button
                      key={option.key}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault()
                        selectAtImageOption(option)
                      }}
                      onMouseEnter={() => setAtImageMenuIndex(optionIndex)}
                      className={`flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left text-xs transition-colors ${
                        optionIndex === atImageMenuIndex
                          ? 'bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300'
                          : 'text-gray-700 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-white/[0.06]'
                        }`}
                    >
                      <AtImageOptionThumb option={option} />
                      <span className="min-w-0 flex-1 truncate font-medium">{option.label}</span>
                      {option.type === 'agent-output' && <span className="shrink-0 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-500 dark:bg-white/[0.06] dark:text-gray-400">历史</span>}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div
              ref={textareaRef}
              contentEditable
              suppressContentEditableWarning
              onInput={(e) => {
                isUserInputRef.current = true
                const el = e.currentTarget
                const range = getContentEditableSelection(el)
                setCursorPos(range.start)
                syncMentionTagSelection(el)
                const text = getContentEditablePlainText(el)
                setPrompt(text)
                setAtImageMenuIndex(0)
                setAtImageMenuDismissed(false)
              }}
              onSelect={(e) => {
                const el = e.currentTarget
                const range = getContentEditableSelection(el)
                setCursorPos(range.start)
                syncMentionTagSelection(el)
                setAtImageMenuIndex(0)
                setAtImageMenuDismissed(false)
              }}
              onKeyDown={handleKeyDown}
              onPaste={handlePromptPaste}
              onCopy={handlePromptCopy}
              onClick={(e) => {
                const el = textareaRef.current
                if (!el) return
                const target = e.target as HTMLElement
                if (target.classList.contains('mention-tag')) {
                  const sel = window.getSelection()
                  if (sel) {
                    const range = document.createRange()
                    range.selectNode(target)
                    sel.removeAllRanges()
                    sel.addRange(range)
                    syncMentionTagSelection(el)
                  }
                  return
                }

                syncMentionTagSelection(el)
              }}
              aria-label={promptPlaceholder}
              className="col-start-1 row-start-1 min-h-[42px] w-full overflow-hidden ios-rounded-scroll-fix whitespace-pre-wrap break-words rounded-2xl border border-gray-200/60 bg-white/50 pl-4 pr-10 py-3 text-sm leading-relaxed shadow-sm outline-none transition-[border-color,box-shadow] duration-200 focus:ring-1 focus:ring-blue-300/40 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-gray-100 dark:focus:ring-blue-500/30"
            />
            {prompt.length === 0 && (
              <div className="prompt-placeholder col-start-1 row-start-1 pointer-events-none pl-4 pr-10 py-3 text-sm leading-relaxed text-gray-400 dark:text-gray-500">
                {promptPlaceholder}
              </div>
            )}
            {prompt.length > 0 && (
              <button
                type="button"
                onClick={handleClearPrompt}
                className={`absolute right-3 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-white/[0.08] rounded-full p-1 transition-all duration-200 focus:outline-none z-10 flex items-center justify-center ${
                  isSingleLine ? 'top-1/2 -translate-y-1/2' : 'top-3'
                }`}
                title="清空文本"
              >
                <CloseIcon className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* 参数 + 按钮 */}
          {textOnly ? (
            <div className="mt-2 flex items-center justify-between gap-3">
              <span className="text-xs text-gray-500 dark:text-gray-400">
                {inputImages.length || maskDraft ? '请移除图片和遮罩后发送' : '只发送文字，支持流式回复'}
              </span>
              <button type="button" disabled={!activeAgentIsRunning && (!canSubmit || !!inputImages.length || !!maskDraft)}
                onClick={activeAgentIsRunning ? stopActiveAgentResponse : submitCurrentMode}
                className={`shrink-0 rounded-xl px-4 py-2 text-sm text-white disabled:opacity-50 ${activeAgentIsRunning ? 'bg-red-500' : 'bg-blue-600'}`}>
                {activeAgentIsRunning ? '停止生成' : '发送文本'}
              </button>
            </div>
          ) : <div className="mt-3">
            {/* 桌面端布局 */}
            <div className="hidden sm:flex items-end justify-between gap-3">
              {renderParams(desktopParamGridColumns)}

              <div className="flex gap-2 flex-shrink-0 mb-0.5">
                <div
                  className="relative"
                  onMouseEnter={() => setAttachHover(true)}
                  onMouseLeave={() => setAttachHover(false)}
                >
                  <ButtonTooltip visible={attachHover} text={uploadImageTooltipText} />
                  <button
                    onClick={() => !atImageLimit && fileInputRef.current?.click()}
                    className={`p-2.5 rounded-xl transition-all shadow-sm ${
                      atImageLimit
                        ? 'bg-gray-200 dark:bg-white/[0.04] text-gray-300 dark:text-gray-500 cursor-not-allowed'
                        : 'bg-gray-200 dark:bg-white/[0.06] hover:bg-gray-300 dark:hover:bg-white/[0.1] text-gray-500 dark:text-gray-300 hover:shadow'
                    }`}
                    aria-label={uploadImageTooltipText}
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
                    </svg>
                  </button>
                </div>
                <div
                  className="relative"
                  onMouseEnter={() => setSubmitHover(true)}
                  onMouseLeave={() => setSubmitHover(false)}
                >
                  <ButtonTooltip visible={(activeAgentIsRunning || !hasSubmitApiConfig) && submitHover} text={submitTooltipText} />
                  <button
                    onClick={() => activeAgentIsRunning ? stopActiveAgentResponse() : hasSubmitApiConfig ? submitCurrentMode() : setShowSettings(true)}
                    disabled={activeAgentIsRunning ? false : usingAccount || hasSubmitApiConfig ? !canSubmit : false}
                    className={`p-2.5 rounded-xl transition-all shadow-sm hover:shadow ${
                      activeAgentIsRunning
                        ? 'bg-red-500 text-white hover:bg-red-600'
                        : !hasSubmitApiConfig
                        ? 'bg-gray-300 dark:bg-white/[0.06] text-white cursor-pointer'
                        : 'bg-blue-500 text-white hover:bg-blue-600 disabled:bg-gray-300 dark:disabled:bg-white/[0.04] disabled:opacity-50 disabled:cursor-not-allowed'
                    }`}
                    aria-label={submitButtonAriaLabel}
                  >
                    {activeAgentIsRunning ? (
                      <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                        <rect x="7" y="7" width="10" height="10" rx="1.5" />
                      </svg>
                    ) : (
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                      </svg>
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* 移动端布局 */}
            <div className="sm:hidden flex flex-col gap-2">
              {renderParams('grid-cols-2', true)}
              <div className="h-2" />

              <div className="flex items-center gap-2">
                <div
                  className="relative"
                  onMouseEnter={() => setAttachHover(true)}
                  onMouseLeave={() => setAttachHover(false)}
                >
                  <ButtonTooltip visible={attachHover} text={uploadImageTooltipText} />
                  <button
                    onClick={() => {
                      if (!atImageLimit) {
                        setShowMobileUploadMenu(!showMobileUploadMenu)
                      }
                    }}
                    className={`p-2.5 rounded-xl transition-all shadow-sm flex-shrink-0 ${
                      atImageLimit
                        ? 'bg-gray-200 dark:bg-white/[0.04] text-gray-300 dark:text-gray-500 cursor-not-allowed'
                        : 'bg-gray-200 dark:bg-white/[0.06] hover:bg-gray-300 dark:hover:bg-white/[0.1] text-gray-500 dark:text-gray-300'
                    }`}
                    aria-label={uploadImageTooltipText}
                  >
                    <svg
                      className={`w-5 h-5 transition-transform duration-200 ${showMobileUploadMenu ? 'rotate-90' : ''}`}
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                  </button>

                  {/* Mobile Upload Menu */}
                  {showMobileUploadMenu && (
                    <>
                      <div
                        className="fixed inset-0 z-40"
                        onClick={() => setShowMobileUploadMenu(false)}
                      />
                      <div className="absolute bottom-full left-0 mb-2 w-32 bg-white dark:bg-gray-800 rounded-xl shadow-lg border border-gray-100 dark:border-gray-700 overflow-hidden z-50 animate-in fade-in slide-in-from-bottom-2 duration-200">
                        <button
                          className="w-full px-4 py-3 text-left text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/50 flex items-center gap-2 transition-colors"
                          onClick={() => {
                            setShowMobileUploadMenu(false)
                            cameraInputRef.current?.click()
                          }}
                        >
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
                          </svg>
                          拍照
                        </button>
                        <button
                          className="w-full px-4 py-3 text-left text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/50 flex items-center gap-2 transition-colors"
                          onClick={() => {
                            setShowMobileUploadMenu(false)
                            fileInputRef.current?.click()
                          }}
                        >
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                          </svg>
                          上传图片
                        </button>
                      </div>
                    </>
                  )}
                </div>
                <div
                  className="relative flex-1"
                  onMouseEnter={() => setSubmitHover(true)}
                  onMouseLeave={() => setSubmitHover(false)}
                >
                  <ButtonTooltip visible={(activeAgentIsRunning || !hasSubmitApiConfig) && submitHover} text={submitTooltipText} />
                  <button
                    onClick={() => activeAgentIsRunning ? stopActiveAgentResponse() : hasSubmitApiConfig ? submitCurrentMode() : setShowSettings(true)}
                    disabled={activeAgentIsRunning ? false : usingAccount || hasSubmitApiConfig ? !canSubmit : false}
                    aria-label={submitButtonAriaLabel}
                    className={`w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium transition-all shadow-sm ${
                      activeAgentIsRunning
                        ? 'bg-red-500 text-white hover:bg-red-600'
                        : !hasSubmitApiConfig
                        ? 'bg-gray-300 dark:bg-white/[0.06] text-white cursor-pointer'
                        : 'bg-blue-500 text-white hover:bg-blue-600 disabled:bg-gray-300 dark:disabled:bg-white/[0.04] disabled:opacity-50 disabled:cursor-not-allowed'
                    }`}
                  >
                    {activeAgentIsRunning ? (
                      <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                        <rect x="7" y="7" width="10" height="10" rx="1.5" />
                      </svg>
                    ) : (
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                      </svg>
                    )}
                    {activeAgentIsRunning ? '停止生成' : maskDraft ? '遮罩编辑' : '生成图像'}
                  </button>
                </div>
              </div>
            </div>
          </div>}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={handleFileUpload}
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={handleFileUpload}
          />
          <input
            ref={replaceFileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleReplaceFileUpload}
          />
          </div>
        </div>
        </div>
        <button
          ref={(node) => {
            capsuleRef.current = node
            expandButtonRef.current = node
          }}
          type="button"
          onClick={expandComposer}
          className={`input-bar-expand-capsule${portalManaged ? ' composer-disclosure-cue' : ''}`}
          aria-label="展开输入框"
          aria-controls="image-generation-composer"
          aria-expanded={inputBarPresentation.expandAriaExpanded}
          tabIndex={inputBarPresentation.capsuleTabIndex}
        >
          <ChevronDownIcon className="h-4 w-4 rotate-180" />
          <span>展开输入框</span>
        </button>
      </div>
    </>
  )
}
