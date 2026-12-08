'use client'

import * as DialogPrimitive from '@radix-ui/react-dialog'
import { useState, type ReactNode } from 'react'

/**
 * The question asked before something irreversible happens.
 *
 * This replaced window.confirm, which blocked the whole tab, could not say
 * more than one line, and looked like a browser error rather than part of
 * the app. The important part is not the styling: it is that this one can
 * list what will actually happen, which a one-line prompt cannot.
 *
 * Only for writes that cannot be undone from the screen. A confirmation on
 * something reversible teaches people to click through confirmations.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  risks,
  confirmLabel,
  cancelLabel = 'Cancelar',
  tone = 'danger',
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: ReactNode
  /** What will happen, one consequence per line. */
  risks?: ReactNode[]
  confirmLabel: string
  cancelLabel?: string
  tone?: 'danger' | 'normal'
  onConfirm: () => void | Promise<void>
}) {
  const [pending, setPending] = useState(false)

  async function confirm() {
    setPending(true)
    try {
      await onConfirm()
      onOpenChange(false)
    } finally {
      setPending(false)
    }
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-[2px] data-[state=open]:animate-[overlay-in_160ms_ease-out]" />
        <DialogPrimitive.Content
          role="alertdialog"
          className="fixed top-1/2 left-1/2 z-50 w-[min(30rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-line bg-surface p-6 shadow-pop"
        >
          {/* No icon tile: the words say what happens, and the button's colour says how much it matters. */}
          <div className="flex min-w-0 flex-col gap-2">
            <DialogPrimitive.Title className="display text-xl text-ink">{title}</DialogPrimitive.Title>
            {description ? (
              <DialogPrimitive.Description className="text-sm text-muted">{description}</DialogPrimitive.Description>
            ) : null}
            {risks && risks.length > 0 ? (
              <ul className="mt-2 flex flex-col gap-2 rounded-lg border border-line bg-surface-sunk p-4 text-sm text-ink-soft">
                {risks.map((risk, index) => (
                  <li key={index} className="flex gap-2">
                    <span aria-hidden="true" className="text-faint">
                      •
                    </span>
                    <span>{risk}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <div className="mt-6 flex justify-end gap-2">
            <DialogPrimitive.Close asChild>
              <button
                type="button"
                className="flex h-9 items-center rounded-lg border border-line bg-surface px-3.5 text-sm font-medium text-ink transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {cancelLabel}
              </button>
            </DialogPrimitive.Close>
            <button
              type="button"
              onClick={confirm}
              disabled={pending}
              className={`flex h-9 items-center rounded-lg border px-3.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60 ${
                tone === 'danger'
                  ? 'border-danger bg-danger text-surface hover:bg-danger/90 focus-visible:outline-danger'
                  : 'border-primary bg-primary text-primary-ink hover:border-primary-hover hover:bg-primary-hover focus-visible:outline-accent'
              }`}
            >
              {pending ? 'Un momento…' : confirmLabel}
            </button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
