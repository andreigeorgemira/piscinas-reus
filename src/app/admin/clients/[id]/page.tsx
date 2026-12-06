import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { PageHeader } from '@/app/admin/page-header'
import { HEADER_BUTTON_CLASS } from '@/app/admin/price-book/ui'
import { getCompanySettings } from '@/lib/settings/queries'
import { NewQuoteButton } from '@/app/admin/quotes/new-quote-dialog'
import { QuoteRow } from '@/app/admin/quotes/quote-row'
import { DataTable, TableEmpty, type TableColumn } from '@/components/ui/table'
import { requireStaff } from '@/lib/auth/require-staff'
import { getClient } from '@/lib/clients/queries'
import { listQuotes } from '@/lib/quotes/queries'
import { EditClientButton } from '../client-dialog'
import { PortalAccount } from '../portal-account'

export const metadata: Metadata = { title: 'Cliente' }

/** The quotes of one client: the reference column already says whose they are. */
const COLUMNS: TableColumn[] = [
  // Fixed widths for the figures, the remainder for the client's name. Here
  // every row is the same client, so that remainder may close up entirely:
  // the figures are sized to their widest value and header (headers do not
  // wrap) so that, beside the ficha, they fit in 50rem without the table
  // scrolling sideways at 1440px. The reference keeps a width of its own --
  // left to the remainder it shrank to nothing at 1280px.
  { key: 'reference', label: 'Referencia', width: 'w-36' },
  { key: 'client', label: 'Cliente' },
  { key: 'status', label: 'Estado', width: 'w-28' },
  { key: 'lines', label: 'Líneas', width: 'w-16', align: 'right' },
  { key: 'created', label: 'Creado', width: 'w-24' },
  { key: 'valid', label: 'Válido hasta', width: 'w-26' },
  { key: 'total', label: 'Total sin IVA', width: 'w-28', align: 'right' },
  { key: 'margin', label: 'Margen', width: 'w-28', align: 'right' },
  { key: 'actions', label: 'Acciones', width: 'w-14', srOnly: true },
]

/** How many of a client's quotes the page shows before sending you to the list. */
const SHOWN_QUOTES = 25

function Row({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className={`flex min-w-0 flex-col gap-1 ${wide ? 'col-span-full' : ''}`}>
      <span className="text-xs text-muted">{label}</span>
      <span className="text-sm text-ink">{children}</span>
    </div>
  )
}

/**
 * One client, and what has been quoted to them.
 *
 * This is where a quote is usually started: staff look the client up, read what
 * was offered last time, and open the next one from the button in this header
 * with the client already filled in.
 */
export default async function ClientPage({ params }: PageProps<'/admin/clients/[id]'>) {
  const { id } = await params

  const { supabase, companyId } = await requireStaff()

  const client = await getClient(supabase, companyId, id)
  if (!client) {
    notFound()
  }

  const [listing, settings] = await Promise.all([
    listQuotes(supabase, companyId, { clientId: id, pageSize: SHOWN_QUOTES }),
    getCompanySettings(supabase, companyId),
  ])

  const created = new Date(client.createdAt).toLocaleDateString('es-ES')

  return (
    <>
      <PageHeader
        title={client.fullName}
        meta={
          <span className="flex items-center gap-2">
            <span className="max-w-80 truncate">{client.email}</span>
            {client.city ? <span className="text-faint">{client.city}</span> : null}
          </span>
        }
      >
        <Link href="/admin/clients" className={HEADER_BUTTON_CLASS}>
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="text-muted"
            aria-hidden="true"
          >
            <path d="M9.8 3.6 5.4 8l4.4 4.4" />
          </svg>
          {/* Icon only on a phone, where the header is short of room; still its name. */}
          <span className="max-sm:sr-only">Clientes</span>
        </Link>
        <EditClientButton
          client={client}
          label={`Editar ${client.fullName}`}
          className={HEADER_BUTTON_CLASS}
        >
          Editar
        </EditClientButton>
        <NewQuoteButton
          client={{ id: client.id, fullName: client.fullName }}
          defaultVatRate={settings.defaultVatRate}
        />
      </PageHeader>

      {/*
        Side by side from 90rem (1440px), the first width at which the table's
        50rem of figures fits beside the ficha; below that the two stack and the
        page scrolls, rather than the table scrolling sideways. Side by side,
        each column is as tall as what it holds and no taller -- a client with
        no quotes gets a short card with one line in it, not an empty table
        stretched down the screen -- and a long list scrolls inside its card.
      */}
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-4 md:p-8 min-[90rem]:flex-row min-[90rem]:items-start min-[90rem]:overflow-hidden">
        <div className="flex min-w-0 flex-col min-[90rem]:max-h-full min-[90rem]:min-h-0 min-[90rem]:flex-1">
          <DataTable
            columns={COLUMNS}
            empty={
              listing.quotes.length === 0 ? (
                <TableEmpty message="Este cliente todavía no tiene presupuestos" />
              ) : undefined
            }
            footer={
              listing.total > listing.shown ? (
                <div className="border-t border-line-soft px-3 py-2.5">
                  <Link
                    href={`/admin/quotes?client=${client.id}`}
                    className="text-xs text-accent underline underline-offset-2"
                  >
                    Ver los {listing.total} presupuestos de este cliente
                  </Link>
                </div>
              ) : undefined
            }
          >
            <tbody>
              {listing.quotes.map((quote) => (
                <QuoteRow key={quote.id} quote={quote} />
              ))}
            </tbody>
          </DataTable>
        </div>

        <aside
          aria-label="Ficha del cliente"
          className="flex shrink-0 flex-col gap-4 min-[90rem]:max-h-full min-[90rem]:w-72 min-[90rem]:overflow-y-auto"
        >
          <div className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-5 shadow-card">
            <h2 className="text-base font-medium text-ink">Ficha</h2>

            {/* One column beside the table; when stacked under it, the pairs share the width. */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 min-[90rem]:grid-cols-1">
              <Row label="Correo">
                <span className="wrap-anywhere">{client.email}</span>
              </Row>
              <Row label="Teléfono">
                <span className="num">{client.phone ?? '—'}</span>
              </Row>
              <Row label="Dirección">
                {client.address ?? '—'}
                {client.postalCode || client.city ? (
                  <span className="block text-xs text-muted">
                    <span className="num">{client.postalCode ?? ''}</span>{' '}
                    {client.city ?? ''}
                  </span>
                ) : null}
              </Row>
              <Row label="Cuenta del portal">
                {/*
                  clients.user_id is written by the account-linking trigger when
                  somebody registers with this email (0008_account_linking.sql),
                  never by the form on this screen. Saying which of the two states
                  it is in is the whole value of the row.
                */}
                <PortalAccount linked={client.userId !== null} linkedLabel="Vinculada" />
              </Row>
              <Row label="Alta">
                <span className="num">{created}</span>
              </Row>
              {client.notes ? (
                <Row label="Notas" wide>
                  <span className="block whitespace-pre-line text-ink-soft">
                    {client.notes}
                  </span>
                </Row>
              ) : null}
            </div>
          </div>
        </aside>
      </div>
    </>
  )
}
