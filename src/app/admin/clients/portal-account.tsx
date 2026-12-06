/**
 * Whether a client has an account on the portal, said the way StatusBadge says
 * a quote's status: a dot for the state and the word beside it, never colour on
 * its own. The caller sets the type size; the word stays in the text colour.
 */
export function PortalAccount({
  linked,
  linkedLabel,
  className,
}: {
  linked: boolean
  /** What a linked client is called here ("Vinculada", "Con acceso al portal"). */
  linkedLabel: string
  className?: string
}) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-ink-soft ${className ?? ''}`}>
      <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${linked ? 'bg-success' : 'bg-faint'}`} />
      {linked ? linkedLabel : 'Sin cuenta'}
    </span>
  )
}
