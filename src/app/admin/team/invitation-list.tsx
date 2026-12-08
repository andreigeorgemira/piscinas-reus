'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { BUTTON_CLASS } from '@/app/admin/price-book/ui'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { ROLE_LABELS } from '@/lib/auth/company-context'
import { formatSpanishDate } from '@/lib/quotes/public'
import type { PendingInvitation } from '@/lib/team/queries'
import { resendInvitation, revokeInvitation } from './actions'

/** Invitations sent and not yet accepted, each with its way out. */
export function InvitationList({ invitations }: { invitations: PendingInvitation[] }) {
  return (
    <ul className="overflow-hidden rounded-xl border border-line bg-surface shadow-card" aria-label="Invitaciones pendientes">
      {invitations.map((invitation) => (
        <InvitationRow key={invitation.id} invitation={invitation} />
      ))}
    </ul>
  )
}

function InvitationRow({ invitation }: { invitation: PendingInvitation }) {
  const [pending, startTransition] = useTransition()
  const [confirming, setConfirming] = useState(false)

  function resend() {
    startTransition(async () => {
      const result = await resendInvitation(invitation.id)
      if (result.error) toast.error(result.error)
      else if (result.notice?.tone === 'success') toast.success(result.notice.text)
      else if (result.notice) toast.warning(result.notice.text)
    })
  }

  async function revoke() {
    const result = await revokeInvitation(invitation.id)
    if (result.error) toast.error(result.error)
    else toast.success(`Invitación a ${invitation.email} retirada`)
  }

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line-soft px-4 py-3 last:border-0">
      <span className="flex min-w-48 flex-1 flex-col">
        <span className="truncate text-sm text-ink">{invitation.email}</span>
        <span className="text-xs text-muted">
          {ROLE_LABELS[invitation.role]} · caduca el <span className="num">{formatSpanishDate(invitation.expiresAt)}</span>
        </span>
      </span>
      <button type="button" onClick={resend} disabled={pending} className={BUTTON_CLASS}>
        {pending ? 'Enviando…' : 'Reenviar'}
      </button>
      <button type="button" onClick={() => setConfirming(true)} className={BUTTON_CLASS}>
        Retirar
      </button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Retirar la invitación a ${invitation.email}`}
        description="El enlace que recibió deja de funcionar."
        confirmLabel="Retirar invitación"
        onConfirm={revoke}
      />
    </li>
  )
}
