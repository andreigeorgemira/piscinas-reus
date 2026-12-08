'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { DANGER_ICON_BUTTON_CLASS } from '@/app/admin/price-book/ui'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { ROLE_LABELS } from '@/lib/auth/company-context'
import { initialsOf } from '@/lib/settings/brand'
import type { TeamMember } from '@/lib/team/queries'
import { changeMemberRole, removeMember } from './actions'

const LIST_CLASS = 'overflow-hidden rounded-xl border border-line bg-surface shadow-card'
const SELECT_CLASS =
  'h-8 rounded-md border border-line bg-surface px-2 text-sm text-ink transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:opacity-60'

/**
 * The people of the company. The owner and the person looking are shown but
 * not editable: nobody changes the owner's role or their own, which is what
 * the database refuses as well (0022_team.sql).
 */
export function MemberList({ members, currentUserId }: { members: TeamMember[]; currentUserId: string }) {
  return (
    <ul className={LIST_CLASS} aria-label="Personas del equipo">
      {members.map((member) => (
        <MemberRow key={member.userId} member={member} isSelf={member.userId === currentUserId} />
      ))}
    </ul>
  )
}

function MemberRow({ member, isSelf }: { member: TeamMember; isSelf: boolean }) {
  const [pending, startTransition] = useTransition()
  const [confirming, setConfirming] = useState(false)
  const editable = !isSelf && member.role !== 'owner'
  const name = member.fullName ?? member.email

  function changeRole(role: string) {
    startTransition(async () => {
      const result = await changeMemberRole(member.userId, role)
      if (result.error) toast.error(result.error)
      else toast.success(`${name} ahora es ${ROLE_LABELS[role as 'admin' | 'staff']}`)
    })
  }

  async function remove() {
    const result = await removeMember(member.userId)
    if (result.error) toast.error(result.error)
    else toast.success(`${name} ya no está en el equipo`)
  }

  return (
    <li className="flex items-center gap-3 border-b border-line-soft px-4 py-3 last:border-0">
      <span
        aria-hidden="true"
        className="flex size-8 shrink-0 items-center justify-center rounded-full border border-line bg-surface-sunk text-2xs font-medium text-ink-soft"
      >
        {initialsOf(name)}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium text-ink">
          {name}
          {isSelf ? <span className="ml-2 text-xs font-normal text-muted">Tú</span> : null}
        </span>
        {member.fullName ? <span className="truncate text-xs text-muted">{member.email}</span> : null}
      </span>

      {editable ? (
        <>
          <label className="sr-only" htmlFor={`role-${member.userId}`}>
            Permisos de {name}
          </label>
          <select
            id={`role-${member.userId}`}
            value={member.role}
            disabled={pending}
            onChange={(event) => changeRole(event.target.value)}
            className={SELECT_CLASS}
          >
            <option value="staff">{ROLE_LABELS.staff}</option>
            <option value="admin">{ROLE_LABELS.admin}</option>
          </select>
          <button
            type="button"
            onClick={() => setConfirming(true)}
            aria-label={`Quitar a ${name} del equipo`}
            className={DANGER_ICON_BUTTON_CLASS}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
          <ConfirmDialog
            open={confirming}
            onOpenChange={setConfirming}
            title={`Quitar a ${name} del equipo`}
            description="Deja de entrar en el panel de esta empresa en cuanto confirmes."
            risks={[
              'Lo que hizo se queda: sus presupuestos y clientes siguen en la empresa.',
              'Su cuenta no se borra. Para que vuelva, invítalo otra vez.',
            ]}
            confirmLabel="Quitar del equipo"
            onConfirm={remove}
          />
        </>
      ) : (
        <span className="w-28 text-right text-xs text-ink-soft">{ROLE_LABELS[member.role]}</span>
      )}
    </li>
  )
}
