'use client'

import * as DialogPrimitive from '@radix-ui/react-dialog'
import { useActionState, useEffect, useId } from 'react'
import { toast } from 'sonner'
import { updateProfile } from './profile-actions'
import { idleProfileState } from './profile-state'

const FIELD_CLASS =
  'h-9 rounded-lg border border-line bg-surface px-3 text-sm text-ink placeholder:text-faint transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'

/**
 * The signed-in user's own details. Two fields, because two is what the
 * profiles table holds that a person would want to change about themselves;
 * the email is the account itself and changing it is a different job.
 */
export function ProfileDialog({
  open,
  onOpenChange,
  email,
  fullName,
  phone,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  email: string
  fullName: string
  phone: string
}) {
  const nameId = useId()
  const phoneId = useId()

  const [state, formAction, pending] = useActionState(updateProfile, idleProfileState)

  useEffect(() => {
    if (state.saved) {
      toast.success('Perfil guardado')
      onOpenChange(false)
    }
  }, [state.saved, onOpenChange])

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-[2px] data-[state=open]:animate-[overlay-in_160ms_ease-out]" />
        <DialogPrimitive.Content className="fixed top-1/2 left-1/2 z-50 w-[min(26rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-line bg-surface p-6 shadow-pop">
          <DialogPrimitive.Title className="display text-xl text-ink">
            Tu perfil
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="pt-2 text-sm text-muted">
            {email}
          </DialogPrimitive.Description>

          <form action={formAction} className="flex flex-col gap-4 pt-5">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={nameId} className="text-xs font-medium">
                Nombre y apellidos
              </label>
              <input
                id={nameId}
                name="full_name"
                defaultValue={fullName}
                maxLength={120}
                placeholder="Andrei Mira"
                className={FIELD_CLASS}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor={phoneId} className="text-xs font-medium">
                Teléfono
              </label>
              <input
                id={phoneId}
                name="phone"
                defaultValue={phone}
                maxLength={40}
                inputMode="tel"
                placeholder="655 11 22 33"
                className={FIELD_CLASS}
              />
            </div>

            {state.error ? (
              <p role="alert" className="text-xs text-danger">
                {state.error}
              </p>
            ) : null}

            <div className="flex justify-end gap-2 pt-2">
              <DialogPrimitive.Close asChild>
                <button
                  type="button"
                  className="flex h-9 items-center rounded-lg border border-line bg-surface px-3.5 text-sm font-medium text-ink transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Cancelar
                </button>
              </DialogPrimitive.Close>
              <button
                type="submit"
                disabled={pending}
                className="flex h-9 items-center rounded-lg border border-primary bg-primary px-3.5 text-sm font-medium text-primary-ink transition-colors hover:border-primary-hover hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
              >
                {pending ? 'Guardando…' : 'Guardar'}
              </button>
            </div>
          </form>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
