import type { Metadata } from 'next'
import Link from 'next/link'
import { PageHeader } from '@/app/admin/page-header'
import { ACTION_BAR_FORM_ID, ActionBar, FilterChip } from '@/components/ui/action-bar'
import { PAGE_SIZES, Paginator } from '@/components/ui/paginator'
import { DataTable, TableEmpty, type TableColumn } from '@/components/ui/table'
import { requireStaff } from '@/lib/auth/require-staff'
import { listClientOptions } from '@/lib/clients/queries'
import { getCompanySettings } from '@/lib/settings/queries'
import { listQuoteCardSummaries, listQuotes } from '@/lib/quotes/queries'
import { QUOTE_STATUS_LABELS, QUOTE_STATUSES, type QuoteStatus } from '@/lib/quotes/status'
import { NewQuoteButton } from './new-quote-dialog'
import { countQuotesByStatus, StatusTabs } from './status-tabs'
import { QuoteRow } from './quote-row'
import { CardCollection } from '@/components/ui/card-collection'
import { readListView, ViewToggle } from '@/components/ui/view-toggle'
import { QuoteCards } from './quote-cards'

export const metadata: Metadata = { title: 'Presupuestos' }

const COLUMNS: TableColumn[] = [
  // Fixed widths for the figures, the remainder for the client's name: the one
  // column that can lose letters without losing meaning. The reference gets a
  // width of its own -- left to the remainder it shrank to nothing at 1280px.
  { key: 'reference', label: 'Referencia', width: 'w-40' },
  { key: 'client', label: 'Cliente' },
  { key: 'status', label: 'Estado', width: 'w-32' },
  { key: 'lines', label: 'Líneas', width: 'w-16', align: 'right' },
  { key: 'created', label: 'Creado', width: 'w-24' },
  { key: 'valid', label: 'Válido hasta', width: 'w-28' },
  { key: 'total', label: 'Total sin IVA', width: 'w-32', align: 'right' },
  { key: 'margin', label: 'Margen', width: 'w-28', align: 'right' },
  { key: 'actions', label: 'Acciones', width: 'w-16', srOnly: true },
]

const FILTER_FIELD_CLASS =
  'h-9 w-full rounded-lg border border-line bg-surface px-2.5 text-sm text-ink placeholder:text-faint focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'

/** Reads a query value that may legally arrive repeated (`?q=a&q=b`). */
function firstValue(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? ''
  return value ?? ''
}

export default async function QuotesPage({ searchParams }: PageProps<'/admin/quotes'>) {
  const search = await searchParams

  const requestedSize = Number.parseInt(firstValue(search.size), 10)
  const requestedPage = Number.parseInt(firstValue(search.page), 10)
  const requestedStatus = firstValue(search.status)

  const query = {
    q: firstValue(search.q).trim(),
    // Anything not in the enum is dropped rather than passed to an .eq() on an
    // enum column: a typo in a pasted URL should show the list, not an error.
    status: (QUOTE_STATUSES as readonly string[]).includes(requestedStatus) ? requestedStatus : '',
    client: firstValue(search.client),
    size: PAGE_SIZES.includes(requestedSize) ? requestedSize : PAGE_SIZES[1]!,
    page: Number.isFinite(requestedPage) && requestedPage > 1 ? requestedPage : 1,
    // Cards unless the table was asked for (?vista=tabla).
    view: readListView(search.vista),
  }

  const base = '/admin/quotes'

  /** This screen's address with part of the query changed. Defaults stay out. */
  function href(changes: Partial<typeof query> = {}): string {
    const next = { ...query, ...changes }
    const params = new URLSearchParams()
    if (next.q) params.set('q', next.q)
    if (next.status) params.set('status', next.status)
    if (next.client) params.set('client', next.client)
    if (next.size !== PAGE_SIZES[1]) params.set('size', String(next.size))
    if (next.page > 1) params.set('page', String(next.page))
    if (next.view === 'table') params.set('vista', 'tabla')
    const queryString = params.toString()
    return queryString ? `${base}?${queryString}` : base
  }

  const { supabase, companyId } = await requireStaff()

  const [listing, clients, settings, counts] = await Promise.all([
    listQuotes(supabase, companyId, {
      search: query.q,
      status: query.status === '' ? null : (query.status as QuoteStatus),
      clientId: query.client === '' ? null : query.client,
      page: query.page,
      pageSize: query.size,
    }),
    listClientOptions(supabase, companyId),
    getCompanySettings(supabase, companyId),
    countQuotesByStatus(supabase, companyId),
  ])

  // The little document on each card: read only when cards are shown.
  const summaries =
    query.view === 'cards'
      ? await listQuoteCardSummaries(
          supabase,
          listing.quotes.map((quote) => quote.id),
        )
      : {}

  const filterCount = (query.status ? 1 : 0) + (query.client ? 1 : 0)
  const filtering = filterCount > 0 || query.q !== ''

  const clientName = clients.find((option) => option.id === query.client)?.fullName ?? ''

  const chips = [
    query.status ? (
      <FilterChip
        key="status"
        label="Estado"
        value={QUOTE_STATUS_LABELS[query.status as QuoteStatus]}
        href={href({ status: '', page: 1 })}
      />
    ) : null,
    query.client && clientName ? (
      <FilterChip
        key="client"
        label="Cliente"
        value={clientName}
        href={href({ client: '', page: 1 })}
      />
    ) : null,
  ].filter(Boolean)

  const toolbar = (<ActionBar
              action={base}
              searchValue={query.q}
              searchLabel="Buscar presupuestos"
              searchPlaceholder="Buscar referencia, título o cliente"
              hidden={{
        ...(query.size === PAGE_SIZES[1] ? {} : { size: String(query.size) }),
        ...(query.view === 'table' ? { vista: 'tabla' } : {}),
      }}
              filterCount={filterCount}
              onClearFilters={href({ status: '', client: '', page: 1 })}
              chips={chips.length > 0 ? chips : undefined}
              filters={
                <div className="flex flex-col gap-3">
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-muted">Estado</span>
                    <select
                      form={ACTION_BAR_FORM_ID}
                      name="status"
                      defaultValue={query.status}
                      className={FILTER_FIELD_CLASS}
                    >
                      <option value="">Todos</option>
                      {QUOTE_STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {QUOTE_STATUS_LABELS[status]}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-muted">Cliente</span>
                    <select
                      form={ACTION_BAR_FORM_ID}
                      name="client"
                      defaultValue={query.client}
                      className={FILTER_FIELD_CLASS}
                    >
                      <option value="">Todos</option>
                      {clients.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.fullName}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              }
            />
  )

  const empty = listing.quotes.length === 0 ? (
              <TableEmpty
                message={
                  filtering
                    ? 'Ningún presupuesto coincide con la búsqueda'
                    : 'Todavía no hay presupuestos. Crea el primero.'
                }
              >
                {filtering ? (
                  <Link href={base} className="text-sm text-accent underline-offset-2 hover:underline">
                    Ver todos los presupuestos
                  </Link>
                ) : null}
              </TableEmpty>
            ) : undefined

  const footer = (<Paginator
              page={listing.page}
              pageCount={listing.pageCount}
              pageSize={listing.pageSize}
              shown={listing.shown}
              total={listing.total}
              noun="presupuestos"
              pageHrefs={{
                previous: listing.page > 1 ? href({ page: listing.page - 1 }) : null,
                next: listing.page < listing.pageCount ? href({ page: listing.page + 1 }) : null,
              }}
              sizeHrefs={PAGE_SIZES.map((size) => ({ size, href: href({ size, page: 1 }) }))}
            />
  )

  return (
    <>
      <PageHeader
        title="Presupuestos"
        meta={
          filtering
            ? `${listing.total} ${listing.total === 1 ? 'resultado' : 'resultados'}`
            : `${listing.total} ${listing.total === 1 ? 'presupuesto' : 'presupuestos'}`
        }
      >
        <NewQuoteButton clients={clients} defaultVatRate={settings.defaultVatRate} />
      </PageHeader>

      <div className="flex min-h-0 flex-1 flex-col gap-4 p-4 md:p-8">
        <div className="flex flex-wrap items-center gap-2">
          <StatusTabs
            current={query.status as QuoteStatus | ''}
            counts={counts}
            hrefFor={(status) => href({ status, page: 1 })}
          />
          <span className="ml-auto" />
          <ViewToggle current={query.view} hrefs={{ cards: href({ view: 'cards' }), table: href({ view: 'table' }) }} />
        </div>
        {query.view === 'cards' ? (
          <CardCollection toolbar={toolbar} empty={empty} footer={footer}>
            <QuoteCards quotes={listing.quotes} summaries={summaries} />
          </CardCollection>
        ) : (
          /*
            With nothing to list the table is as tall as its one line of
            explanation, not a frame stretched over an empty screen: the wrapper
            takes away the height DataTable would otherwise fill.
          */
          <div className={empty ? 'flex flex-col' : 'flex min-h-0 flex-1 flex-col'}>
            <DataTable columns={COLUMNS} toolbar={toolbar} empty={empty} footer={footer}>
              <tbody>
                {listing.quotes.map((quote) => (
                  <QuoteRow key={quote.id} quote={quote} />
                ))}
              </tbody>
            </DataTable>
          </div>
        )}
      </div>
    </>
  )
}
