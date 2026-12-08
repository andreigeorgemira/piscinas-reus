import type { ReactNode } from 'react'

/**
 * The card view's frame, built like DataTable's: the same toolbar on top and
 * the same footer below, with a grid of cards scrolling in between. Switching
 * between the two views moves nothing but the content.
 */
export function CardCollection({
  toolbar,
  footer,
  empty,
  children,
}: {
  toolbar?: ReactNode
  footer?: ReactNode
  empty?: ReactNode
  children?: ReactNode
}) {
  /*
   * Empty, the frame is as tall as the line that explains why, rather than a
   * well stretched over the whole screen with one sentence in the middle.
   */
  if (empty) {
    return (
      <div className="flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card">
        {toolbar}
        <div className="flex justify-center">{empty}</div>
        {footer}
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card">
      {toolbar}
      <div className="relative min-h-0 flex-1 overflow-y-auto bg-surface-sunk/60 p-3">
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{children}</ul>
      </div>
      {footer}
    </div>
  )
}
