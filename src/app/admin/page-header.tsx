import type { ReactNode } from 'react'

/**
 * The bar every admin screen starts with: the page's name on the left, its
 * actions on the right.
 *
 * One component rather than a copy per screen, because the thing that makes
 * a dashboard feel like one tool is that this strip is the same height and
 * the same weight everywhere. h-14 inside a panel inset by 8px, so its
 * centre lands level with the h-18 brand row across the seam. On a phone the
 * actions wrap under a long title instead of squeezing it to one letter.
 */
export function PageHeader({
  title,
  meta,
  children,
}: {
  title: string
  /** A short count or status beside the title. Never a sentence. */
  meta?: ReactNode
  /** Actions, right-aligned. */
  children?: ReactNode
}) {
  return (
    <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-4 py-2 md:h-14 md:flex-nowrap md:px-8 md:py-0">
      <h1 className="display min-w-0 truncate text-xl text-ink md:text-2xl">{title}</h1>
      {meta ? <span className="hidden min-w-0 truncate pt-1 text-sm text-muted sm:inline">{meta}</span> : null}
      {children ? <div className="ml-auto flex shrink-0 items-center gap-2">{children}</div> : null}
    </header>
  )
}
