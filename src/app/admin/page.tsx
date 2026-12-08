import type { Metadata } from 'next'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { NewQuoteButton } from '@/app/admin/quotes/new-quote-dialog'
import { StatusBadge } from '@/app/admin/quotes/status-badge'
import { requireStaff } from '@/lib/auth/require-staff'
import { listClientOptions } from '@/lib/clients/queries'
import { roundMoney } from '@/lib/money'
import { plural } from '@/lib/plural'
import { formatEuros } from '@/lib/price-book/decimal'
import { listQuotes, type QuoteListRow } from '@/lib/quotes/queries'
import { getCompanySettings } from '@/lib/settings/queries'
import { PageHeader } from './page-header'

export const metadata: Metadata = { title: 'Panel' }

/** How many quotes of one status the panel reads to add up their value. */
const SUMMED = 100

/** A quote waiting this many days for an answer is worth a call. */
const CHASE_AFTER_DAYS = 7

function daysSince(iso: string | null, now: Date): number | null {
  if (!iso) return null
  return Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000)
}

function sumOf(quotes: QuoteListRow[]): number {
  return roundMoney(quotes.reduce((sum, quote) => sum + quote.totals.grandTotal, 0))
}

type Stage = {
  href: string
  label: string
  count: number
  value: number
  /** The bar segment and the legend dot. Only the stage that matters gets the accent. */
  tone: string
}

/**
 * The money in the pipeline as one bar: what is still being written, what is
 * out with clients, what they have signed. Out with clients is the figure a
 * working day is about -- it is what a phone call can still win -- so it
 * carries the accent and the headline; the other two sit in neutral steps.
 */
function Pipeline({ stages, open, toChase }: { stages: Stage[]; open: Stage; toChase: number }) {
  const total = stages.reduce((sum, stage) => sum + stage.value, 0)

  return (
    <section
      aria-labelledby="pipeline-title"
      className="grid grid-cols-1 gap-8 rounded-xl border border-line bg-surface p-6 shadow-card lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-end lg:gap-12 lg:p-8"
    >
      <div className="flex flex-col gap-2">
        <h2 id="pipeline-title" className="text-sm text-muted">
          En juego
        </h2>
        <p className="display num text-3xl text-ink md:text-4xl">{formatEuros(open.value)}</p>
        <p className="text-sm text-muted">
          {open.count === 0
            ? 'Ningún presupuesto espera respuesta'
            : `${plural(open.count, 'presupuesto espera', 'presupuestos esperan')} respuesta`}
          {toChase > 0 ? (
            <span className="text-warn"> · {toChase} para llamar</span>
          ) : null}
        </p>
      </div>

      <div className="flex flex-col gap-4">
        <div
          aria-hidden="true"
          className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-surface-sunk"
        >
          {total > 0
            ? stages
                .filter((stage) => stage.value > 0)
                .map((stage) => (
                  <span
                    key={stage.href}
                    className={`h-full ${stage.tone}`}
                    style={{ width: `${(stage.value / total) * 100}%` }}
                  />
                ))
            : null}
        </div>
        <ul className="flex flex-col">
          {stages.map((stage) => (
            <li key={stage.href}>
              <Link
                href={stage.href}
                className="-mx-2 flex h-9 items-center rounded-md px-2 text-sm transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
              >
                <span aria-hidden="true" className={`mr-2.5 size-2 shrink-0 rounded-full ${stage.tone}`} />
                <span className="text-ink-soft">{stage.label}</span>
                <span className="num pl-2 text-xs text-muted">{stage.count}</span>
                <span aria-hidden="true" className="leader" />
                <span className="num font-medium text-ink">{formatEuros(stage.value)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

function Panel({
  title,
  action,
  children,
}: {
  title: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card">
      <header className="flex h-12 items-center gap-2 border-b border-line-soft px-5">
        <h2 className="text-base font-medium text-ink">{title}</h2>
        {action ? <span className="ml-auto">{action}</span> : null}
      </header>
      {children}
    </section>
  )
}

function SeeAll({ href }: { href: string }) {
  return (
    <Link
      href={href}
      className="rounded-sm text-sm text-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      Ver todos
    </Link>
  )
}

function QuoteLine({ quote, aside }: { quote: QuoteListRow; aside: ReactNode }) {
  return (
    <li className="border-b border-line-soft last:border-0">
      <Link
        href={`/admin/quotes/${quote.id}`}
        className="flex min-h-15 items-center gap-4 px-5 py-2.5 transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-base text-ink">{quote.title}</span>
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
            <span className="num shrink-0 whitespace-nowrap">{quote.reference}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{quote.clientName ?? 'Sin cliente'}</span>
          </span>
        </span>
        {aside}
      </Link>
    </li>
  )
}

function EmptyLine({ children }: { children: ReactNode }) {
  return <p className="px-5 py-12 text-center text-sm text-muted">{children}</p>
}

/**
 * Where a working day starts: what is waiting on the office, what is waiting on
 * clients, and the button that starts the next quote.
 *
 * Values are the quotes' totals before VAT, the figure the margin is measured
 * against, summed over the latest SUMMED quotes of each status -- a small firm
 * never reaches it, and a large one would want a report rather than a tile.
 */
export default async function AdminHomePage() {
  const { supabase, companyId } = await requireStaff()
  const now = new Date()

  const [drafts, sent, accepted, clients, clientOptions, settings, recent] = await Promise.all([
    listQuotes(supabase, companyId, { status: 'draft', pageSize: SUMMED }),
    listQuotes(supabase, companyId, { status: 'sent', pageSize: SUMMED }),
    listQuotes(supabase, companyId, { status: 'accepted', pageSize: SUMMED }),
    supabase
      .from('clients')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId)
      .then(({ count }) => count ?? 0),
    listClientOptions(supabase, companyId),
    getCompanySettings(supabase, companyId),
    listQuotes(supabase, companyId, { pageSize: 6 }),
  ])

  const waiting = [...sent.quotes].sort((a, b) => (a.sentAt ?? '').localeCompare(b.sentAt ?? '')).slice(0, 6)
  const toChase = sent.quotes.filter((quote) => (daysSince(quote.sentAt, now) ?? 0) >= CHASE_AFTER_DAYS).length

  const longDate = new Intl.DateTimeFormat('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'Europe/Madrid',
  }).format(now)
  // "Viernes, 20 de noviembre": only the first letter, as Spanish writes it.
  const today = longDate.charAt(0).toUpperCase() + longDate.slice(1)

  const open: Stage = {
    href: '/admin/quotes?status=sent',
    label: 'Esperando respuesta',
    count: sent.total,
    value: sumOf(sent.quotes),
    tone: 'bg-accent',
  }
  const stages: Stage[] = [
    {
      href: '/admin/quotes?status=draft',
      label: 'Por enviar',
      count: drafts.total,
      value: sumOf(drafts.quotes),
      tone: 'bg-faint',
    },
    open,
    {
      href: '/admin/quotes?status=accepted',
      label: 'Firmados',
      count: accepted.total,
      value: sumOf(accepted.quotes),
      tone: 'bg-ink-soft',
    },
  ]

  return (
    <>
      <PageHeader title="Panel" meta={today}>
        <NewQuoteButton clients={clientOptions} defaultVatRate={settings.defaultVatRate} />
      </PageHeader>

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 p-4 md:p-8">
          <Pipeline stages={stages} open={open} toChase={toChase} />

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-start">
            <Panel
              title="Esperando respuesta"
              action={sent.total > 0 ? <SeeAll href="/admin/quotes?status=sent" /> : null}
            >
              {waiting.length === 0 ? (
                <EmptyLine>Ningún presupuesto espera respuesta</EmptyLine>
              ) : (
                <ul>
                  {waiting.map((quote) => {
                    const days = daysSince(quote.sentAt, now)
                    const late = (days ?? 0) >= CHASE_AFTER_DAYS
                    return (
                      <QuoteLine
                        key={quote.id}
                        quote={quote}
                        aside={
                          <span className="flex shrink-0 flex-col items-end gap-0.5">
                            <span className="num text-base font-medium text-ink">
                              {formatEuros(quote.totals.grandTotal)}
                            </span>
                            <span className={`num text-xs ${late ? 'text-warn' : 'text-muted'}`}>
                              {days === null ? '' : days === 0 ? 'Enviado hoy' : `Hace ${plural(days, 'día', 'días')}`}
                              {late ? ' · llamar' : ''}
                            </span>
                          </span>
                        }
                      />
                    )
                  })}
                </ul>
              )}
            </Panel>

            <div className="flex flex-col gap-6">
              <Panel title="Últimos presupuestos" action={<SeeAll href="/admin/quotes" />}>
                {recent.quotes.length === 0 ? (
                  <EmptyLine>Todavía no hay presupuestos. Crea el primero con el botón de arriba.</EmptyLine>
                ) : (
                  <ul>
                    {recent.quotes.map((quote) => (
                      <QuoteLine
                        key={quote.id}
                        quote={quote}
                        aside={
                          <span className="flex shrink-0 flex-col items-end gap-0.5">
                            <span className="num text-sm text-ink">{formatEuros(quote.totals.grandTotal)}</span>
                            <StatusBadge status={quote.status} />
                          </span>
                        }
                      />
                    ))}
                  </ul>
                )}
              </Panel>

              <Link
                href="/admin/clients"
                className="flex items-center rounded-xl border border-line bg-surface px-5 py-4 shadow-card transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <span className="text-base text-ink">Clientes</span>
                <span aria-hidden="true" className="leader" />
                <span className="num text-base font-medium text-ink">{clients}</span>
                <span className="pl-1.5 text-sm text-muted">{clients === 1 ? 'ficha' : 'fichas'}</span>
              </Link>
            </div>
          </div>

          <p className="text-xs text-muted">
            Importes sin IVA · Para llamar: más de {CHASE_AFTER_DAYS} días sin respuesta
          </p>
        </div>
      </div>
    </>
  )
}
