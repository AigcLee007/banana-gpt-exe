export default function CompressReferenceImagesButton({ busy, disabled, onClick, variant = 'inline' }: {
  busy: boolean
  disabled?: boolean
  onClick: () => void
  variant?: 'inline' | 'tile'
}) {
  const tile = variant === 'tile'
  return (
    <button
      type="button"
      disabled={disabled || busy}
      aria-label={busy ? '正在压缩参考图' : '压缩参考图'}
      aria-busy={busy}
      title="在本机压缩较大的参考图，可能减少细节"
      onClick={onClick}
      className={'inline-flex shrink-0 items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:opacity-50 ' + (tile
        ? 'h-[52px] w-[52px] flex-col gap-0.5 rounded-xl border border-dashed border-gray-300 text-gray-400 enabled:hover:border-blue-300 enabled:hover:bg-blue-50/50 enabled:hover:text-blue-500 dark:border-white/[0.08] dark:text-gray-500 dark:enabled:hover:bg-blue-950/30'
        : 'min-h-11 gap-1 rounded-lg px-2 text-xs text-[color:var(--app-text-muted)] enabled:hover:bg-[color:var(--app-input)] sm:min-h-7')}
    >
      <svg aria-hidden="true" className={'h-4 w-4 shrink-0' + (busy ? ' motion-safe:animate-spin' : '')} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <path d={busy ? 'M12 3a9 9 0 1 1-9 9' : 'M4 4l5 5m0-5v5H4m16-5-5 5m0-5v5h5M4 20l5-5m0 5v-5H4m16 5-5-5m0 5v-5h5'} />
      </svg>
      <span className={tile ? 'text-[9px] leading-none' : undefined}>{busy ? '压缩中' : '压缩'}</span>
    </button>
  )
}
