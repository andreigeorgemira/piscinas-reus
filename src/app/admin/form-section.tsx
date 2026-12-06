import type { ReactNode } from 'react'

/**
 * A band of a settings-like screen: its name and a line about it on the left,
 * the controls on the right. Ajustes and Equipo are built from these, so the
 * two screens share one rhythm.
 */
export function FormSection({
  title,
  description,
  children,
  bodyClassName = 'grid content-start gap-x-4 gap-y-5 sm:grid-cols-2',
}: {
  title: string
  description: ReactNode
  children: ReactNode
  /** How the right-hand side lays out its children: a two-column form grid unless said otherwise. */
  bodyClassName?: string
}) {
  return (
    // minmax(0, 1fr), not 1fr: a track sized "auto" grows to its longest
    // unbreakable line -- an email address -- and pushes a phone screen sideways.
    <section className="grid grid-cols-[minmax(0,1fr)] gap-5 border-t border-line-soft py-8 first:border-t-0 first:pt-0 md:grid-cols-[16rem_minmax(0,1fr)] md:gap-8">
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-medium text-ink">{title}</h2>
        <p className="text-xs leading-5 text-muted">{description}</p>
      </div>
      <div className={bodyClassName}>{children}</div>
    </section>
  )
}
