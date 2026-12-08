'use client'

import Link from 'next/link'
import { useState, useTransition } from 'react'
import { HEADER_BUTTON_CLASS, ICON_BUTTON_CLASS } from '@/app/admin/price-book/ui'
import { NewQuoteButton } from '@/app/admin/quotes/new-quote-dialog'
import { StatusBadge } from '@/app/admin/quotes/status-badge'
import { PreviewDialog, PreviewSkeleton } from '@/components/ui/preview-dialog'
import { Tooltip } from '@/components/ui/tooltip'
import type { ClientPreview } from '@/lib/clients/preview'
import type { Client } from '@/lib/clients/queries'
import { plural } from '@/lib/plural'
import { formatEuros } from '@/lib/price-book/decimal'
import { initialsOf } from '@/lib/settings/brand'
import { EditClientButton } from './client-dialog'
import { PortalAccount } from './portal-account'
import { loadClientPreview } from './preview-actions'

/** The pencil: 16px beside a word, 14px alone in a 28px icon button. */
function PencilIcon({ size = 16 }: { size?: 14 | 16 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M10.6 2.8 13.2 5.4 5.8 12.8H3.2v-2.6Z" />
    </svg>
  )
}

function Avatar({ name, size = 'md' }: { name: string; size?: 'md' | 'lg' }) {
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-full border border-line bg-surface font-medium text-ink-soft ${
        size === 'lg' ? 'size-12 text-sm' : 'size-10 text-xs'
      }`}
    >
      {initialsOf(name)}
    </span>
  )
}

/** Phone and place on one quiet line, or nothing when neither was taken down. */
function contactLine(client: Client): string {
  const place = [client.postalCode, client.city].filter(Boolean).join(' ')
  return [client.phone, place].filter(Boolean).join(' · ')
}

/** One client in the grid. The whole card opens their preview. */
function ClientCard({ client, onOpen }: { client: Client; onOpen: () => void }) {
  const contact = contactLine(client)

  return (
    <li>
      {/*
        Rows of the grid stretch, so a card without a phone or a place is as
        tall as its neighbours and its footer still lands on the same line.
      */}
      <article className="relative flex h-full flex-col gap-4 rounded-xl border border-line bg-surface p-5 shadow-card transition-[border-color,box-shadow] hover:border-faint/70 hover:shadow-pop">
        <div className="flex items-start gap-3">
          <Avatar name={client.fullName} />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <h3 className="truncate text-sm font-medium text-ink">{client.fullName}</h3>
            <span className="truncate text-xs text-muted">{client.email}</span>
            {contact ? <span className="num truncate text-xs text-muted">{contact}</span> : null}
          </div>
          <Tooltip label="Editar">
            <span className="relative z-10 shrink-0">
              <EditClientButton client={client} label={`Editar ${client.fullName}`} className={ICON_BUTTON_CLASS}>
                <PencilIcon size={14} />
              </EditClientButton>
            </span>
          </Tooltip>
        </div>

        <div className="mt-auto flex items-center justify-between gap-3 border-t border-line-soft pt-4 text-xs">
          <span className="num text-muted">{plural(client.quoteCount, 'presupuesto', 'presupuestos')}</span>
          <PortalAccount linked={client.userId !== null} linkedLabel="Con acceso al portal" />
        </div>

        <button
          type="button"
          onClick={onOpen}
          aria-label={`Ficha de ${client.fullName}`}
          className="absolute inset-0 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        />
      </article>
    </li>
  )
}

/**
 * Clients as cards: who they are and how to reach them. A click opens their
 * card with the latest quotes; the pencil edits their details on the spot.
 */
export function ClientCards({ clients, defaultVatRate }: { clients: Client[]; defaultVatRate: number | null }) {
  const [selected, setSelected] = useState<Client | null>(null)
  const [preview, setPreview] = useState<ClientPreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [, startLoading] = useTransition()

  function open(client: Client) {
    setSelected(client)
    setPreview(null)
    setError(null)
    startLoading(async () => {
      const result = await loadClientPreview(client.id)
      if ('error' in result) setError(result.error)
      else setPreview(result.preview)
    })
  }

  return (
    <>
      {clients.map((client) => (
        <ClientCard key={client.id} client={client} onOpen={() => open(client)} />
      ))}

      {selected ? (
        <PreviewDialog
          open
          onOpenChange={(value) => {
            if (!value) setSelected(null)
          }}
          eyebrow={<span>Cliente</span>}
          title={selected.fullName}
          meta={<span>{selected.email}</span>}
          actions={
            <>
              <EditClientButton client={selected} label={`Editar ${selected.fullName}`} className={HEADER_BUTTON_CLASS}>
                <PencilIcon />
                Editar
              </EditClientButton>
              <Link href={`/admin/clients/${selected.id}`} className={HEADER_BUTTON_CLASS}>
                Abrir ficha
              </Link>
              <NewQuoteButton
                client={{ id: selected.id, fullName: selected.fullName }}
                defaultVatRate={defaultVatRate}
              />
            </>
          }
        >
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : preview ? (
            <ClientPreviewBody preview={preview} />
          ) : (
            <PreviewSkeleton />
          )}
        </PreviewDialog>
      ) : null}
    </>
  )
}

function ClientPreviewBody({ preview }: { preview: ClientPreview }) {
  const { client } = preview
  const place = [client.address, [client.postalCode, client.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')

  return (
    <div className="flex flex-col gap-6">
      <section className="flex items-center gap-4 rounded-xl bg-surface-sunk p-4">
        <Avatar name={client.fullName} size="lg" />
        <div className="grid flex-1 grid-cols-2 gap-4">
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted">Presupuestos</span>
            <span className="num text-lg font-medium text-ink">{preview.quoteCount}</span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted">Aceptado</span>
            <span className="num text-lg font-medium text-ink">{formatEuros(preview.acceptedTotal)}</span>
          </div>
        </div>
      </section>

      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1">
          <dt className="text-xs text-muted">Correo</dt>
          <dd className="truncate text-sm text-ink select-all">{client.email}</dd>
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <dt className="text-xs text-muted">Teléfono</dt>
          <dd className="num truncate text-sm text-ink select-all">{client.phone ?? '—'}</dd>
        </div>
        <div className="flex min-w-0 flex-col gap-1 sm:col-span-2">
          <dt className="text-xs text-muted">Dirección</dt>
          <dd className="text-sm text-ink">{place || '—'}</dd>
        </div>
      </dl>

      {client.notes ? (
        <p className="border-l-2 border-line pl-3 text-sm whitespace-pre-line text-ink-soft">{client.notes}</p>
      ) : null}

      <section className="flex flex-col gap-2">
        <h3 className="text-xs font-medium text-muted">Últimos presupuestos</h3>
        {preview.quotes.length === 0 ? (
          <p className="text-sm text-muted">Todavía no tiene presupuestos</p>
        ) : (
          <ul className="overflow-hidden rounded-xl border border-line">
            {preview.quotes.map((quote) => (
              <li key={quote.id} className="border-b border-line-soft last:border-0">
                <Link
                  href={`/admin/quotes/${quote.id}`}
                  className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="num truncate text-xs text-muted">{quote.reference}</span>
                    <span className="truncate text-sm text-ink">{quote.title}</span>
                  </span>
                  <StatusBadge status={quote.status} />
                  <span className="num w-28 shrink-0 text-right text-sm font-medium text-ink">
                    {formatEuros(quote.total)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
