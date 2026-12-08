'use client'

import { useActionState } from 'react'
import type { JoinState } from './state'
import { idleJoinState } from './state'

type JoinAction = (previous: JoinState, formData: FormData) => Promise<JoinState>

const FIELD_CLASS =
  'h-10 rounded-lg border bg-surface px-3 text-base text-ink shadow-card transition-colors hover:border-faint/60 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'
const PRIMARY_CLASS =
  'flex h-10 items-center justify-center rounded-lg bg-primary px-4 text-base font-medium text-primary-ink shadow-card transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60'

function FormError({ message }: { message: string | null }) {
  return message ? (
    <p role="alert" className="text-sm text-danger">
      {message}
    </p>
  ) : null
}

/** The signed-in person is the one invited: one button. */
export function AcceptForm({ action, companyName }: { action: JoinAction; companyName: string }) {
  const [state, formAction, pending] = useActionState(action, idleJoinState)
  return (
    <form action={formAction} className="flex flex-col gap-4">
      <button type="submit" disabled={pending} className={PRIMARY_CLASS}>
        {pending ? 'Entrando…' : `Unirme a ${companyName}`}
      </button>
      <FormError message={state.error} />
    </form>
  )
}

/** Nobody is signed in: a name and a password make the account and accept in one step. */
export function CreateAccountForm({ action, email }: { action: JoinAction; email: string }) {
  const [state, formAction, pending] = useActionState(action, idleJoinState)
  const fields = state.fields ?? {}

  return (
    <form action={formAction} className="flex flex-col gap-5" noValidate>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="invite-account-email" className="text-sm font-medium text-ink">
          Correo electrónico
        </label>
        <input
          id="invite-account-email"
          type="email"
          value={email}
          readOnly
          autoComplete="username"
          className={`${FIELD_CLASS} border-line bg-surface-sunk text-ink-soft`}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="invite-full-name" className="text-sm font-medium text-ink">
          Tu nombre
        </label>
        <input
          id="invite-full-name"
          name="fullName"
          autoComplete="name"
          required
          maxLength={120}
          aria-invalid={fields.fullName ? true : undefined}
          aria-describedby={fields.fullName ? 'invite-full-name-error' : undefined}
          className={`${FIELD_CLASS} ${fields.fullName ? 'border-danger' : 'border-line'}`}
        />
        {fields.fullName ? (
          <p id="invite-full-name-error" className="text-xs text-danger">
            {fields.fullName}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="invite-password" className="text-sm font-medium text-ink">
          Contraseña
        </label>
        <input
          id="invite-password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={72}
          aria-invalid={fields.password ? true : undefined}
          aria-describedby="invite-password-note"
          className={`${FIELD_CLASS} ${fields.password ? 'border-danger' : 'border-line'}`}
        />
        <p id="invite-password-note" className={`text-xs ${fields.password ? 'text-danger' : 'text-muted'}`}>
          {fields.password ?? 'Al menos 8 caracteres'}
        </p>
      </div>

      <button type="submit" disabled={pending} className={PRIMARY_CLASS}>
        {pending ? 'Creando la cuenta…' : 'Crear cuenta y unirme'}
      </button>
      <FormError message={state.error} />
    </form>
  )
}
