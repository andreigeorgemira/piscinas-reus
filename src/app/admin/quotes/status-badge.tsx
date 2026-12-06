import { QUOTE_STATUS_LABELS, type QuoteStatus } from '@/lib/quotes/status'

/**
 * A quote's status, in the same colours on every screen it appears on.
 *
 * Colour is never the only carrier: the word is always there. The tones come
 * from the design tokens rather than from raw Tailwind palette values, so the
 * badge follows the theme in dark mode without a second set of classes.
 */
/** The dot carries the status colour; the word stays in the text colour. */
const DOTS: Record<QuoteStatus, string> = {
  draft: 'bg-faint',
  sent: 'bg-accent',
  accepted: 'bg-success',
  rejected: 'bg-danger',
}

export function StatusBadge({ status, className }: { status: QuoteStatus; className?: string }) {
  return (
    <span
      className={`inline-flex h-5 items-center gap-1.5 text-xs whitespace-nowrap text-ink-soft ${className ?? ''}`}
    >
      <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${DOTS[status]}`} />
      {QUOTE_STATUS_LABELS[status]}
    </span>
  )
}
