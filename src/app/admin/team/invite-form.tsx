'use client'

import { useActionState, useEffect, useRef } from 'react'
import { HEADER_PRIMARY_BUTTON_CLASS } from '@/app/admin/price-book/ui'
import { inviteMember } from './actions'
import { idleInviteState } from './state'

const FIELD_CLASS =
  'h-9 w-full rounded-lg border bg-surface px-3 text-sm text-ink placeholder:text-faint transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'

/**
 * An address and a role, and the email goes. Nothing else is asked: the
 * person invited types their own name and password when they accept.
 */
export function InviteForm() {
  const [state, formAction, pending] = useActionState(inviteMember, idleInviteState)
  const formRef = useRef<HTMLFormElement>(null)

  // A sent invitation clears the box for the next one; a refused one keeps
  // what was typed so it can be corrected.
  useEffect(() => {
    if (state.notice?.tone === 'success') formRef.current?.reset()
  }, [state])

  return (
    <form ref={formRef} action={formAction} className="flex flex-col gap-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="invite-email" className="text-xs font-medium">
            Correo
          </label>
          <input
            id="invite-email"
            name="email"
            type="email"
            autoComplete="off"
            required
            maxLength={254}
            placeholder="nombre@empresa.es"
            aria-invalid={state.emailError ? true : undefined}
            aria-describedby={state.emailError ? 'invite-email-error' : undefined}
            className={`${FIELD_CLASS} ${state.emailError ? 'border-danger' : 'border-line'}`}
          />
          {state.emailError ? (
            <p id="invite-email-error" className="text-xs text-danger">
              {state.emailError}
            </p>
          ) : null}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="invite-role" className="text-xs font-medium">
            Permisos
          </label>
          <select id="invite-role" name="role" defaultValue="staff" className={`${FIELD_CLASS} border-line`}>
            <option value="staff">Equipo</option>
            <option value="admin">Administrador</option>
          </select>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className={HEADER_PRIMARY_BUTTON_CLASS}>
          {pending ? 'Enviando…' : 'Enviar invitación'}
        </button>
        {state.error ? (
          <p role="alert" className="text-xs text-danger">
            {state.error}
          </p>
        ) : null}
        {state.notice ? (
          <p role="status" className={`text-xs ${state.notice.tone === 'success' ? 'text-success' : 'text-warn'}`}>
            {state.notice.text}
          </p>
        ) : null}
      </div>
    </form>
  )
}
