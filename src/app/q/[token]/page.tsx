import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { BrandMark } from '@/components/ui/brand-mark'
import { formatEuros, formatPercent } from '@/lib/price-book/decimal'
import { UNIT_LABELS } from '@/lib/price-book/schema'
import { formatQuantity } from '@/lib/quotes/quantity'
import { formatSpanishDate, readPublicQuote, type PublicQuoteItem } from '@/lib/quotes/public'
import { letterheadLines } from '@/lib/settings/letterhead'
import { formatVatRate } from '@/lib/vat'
import { createServerSupabaseClient } from '@/lib/supabase/server'
import { Extras } from './extras'
import { QuoteResponse } from './response'

export const metadata: Metadata = {
  title: 'Tu presupuesto',
  // A quote is a private document behind a token. Nothing about it belongs in
  // an index, and the token itself must never end up in one.
  robots: { index: false, follow: false },
}

/**
 * The document a client opens from the link, on any phone, with no account.
 *
 * It is the same quote the editor writes, printed the way it will be printed:
 * grouped, with a subtotal per group, the optional extras apart and tickable,
 * and the total moving as they are ticked. What it never carries is cost,
 * margin or the internal notes -- and what keeps them out is the function the
 * token opens (0015_public_quote_link.sql), not this page.
 *
 * A token that names nothing, a quote still in draft and a token rotated by a
 * reopening all end here as a 404: the page cannot tell them apart, which is
 * the point.
 */
export default async function PublicQuotePage({ params }: PageProps<'/q/[token]'>) {
  const { token } = await params

  const supabase = await createServerSupabaseClient()
  const quote = await readPublicQuote(supabase, token)

  if (!quote) {
    notFound()
  }

  const open = quote.status === 'sent'

  /*
   * Past its validity, and still open.
   *
   * Nothing in the database stops a client signing a quote whose date has
   * passed, and nothing should: prices from three months ago are a conversation,
   * not an error, and the office would rather be rung than have the link die
   * silently. So the page says it plainly and leaves the buttons alone.
   */
  // What the client is asked to pay: with VAT when the quote carries it.
  const payable = quote.totals.vatRate === null ? quote.totals.grandTotal : quote.totals.totalWithVat

  const expired =
    open &&
    quote.validUntil !== null &&
    quote.validUntil < new Date().toISOString().slice(0, 10)

  return (
    <main className="min-h-screen bg-shell px-4 py-8 sm:py-16">
      <div className="mx-auto flex w-full max-w-[52rem] flex-col gap-6">
        {expired ? (
          <p className="rounded-xl border border-warn/40 bg-warn-soft px-5 py-3 text-sm text-warn">
            {`La validez de este presupuesto venció el ${formatSpanishDate(quote.validUntil)}. Puedes firmarlo igualmente, pero escríbenos antes y lo revisamos: los precios pueden haber cambiado.`}
          </p>
        ) : null}

        <article className="overflow-hidden rounded-lg border border-line bg-surface shadow-paper">
          <header className="flex flex-wrap items-start justify-between gap-6 px-6 pt-8 pb-6 sm:px-10">
            <div>
              <div className="flex items-center gap-2.5">
                <BrandMark name={quote.company.tradeName} size="sm" />
                <span className="text-lg font-medium text-ink">
                  {quote.company.tradeName}
                </span>
              </div>
              <p className="pt-3 text-xs leading-5 text-muted">
                {letterheadLines(quote.company).map((line) => (
                  <span key={line} className="block">
                    {line}
                  </span>
                ))}
              </p>
            </div>

            <div className="sm:text-right">
              <span className="text-xs text-muted">
                Presupuesto
              </span>
              <span className="num block text-base font-medium text-ink">
                {quote.reference}
              </span>
              <span className="num block pt-1 text-xs text-muted">
                {formatSpanishDate(quote.sentAt?.slice(0, 10) ?? null)}
              </span>
              {quote.validUntil ? (
                <span className="num block pt-1 text-xs text-muted">
                  {`Válido hasta el ${formatSpanishDate(quote.validUntil)}`}
                </span>
              ) : null}
            </div>
          </header>

          <div className="mx-6 flex flex-wrap gap-8 border-y border-ink/80 py-6 sm:mx-10">
            {quote.client ? (
              <div className="min-w-[12rem] flex-1">
                <span className="text-xs text-muted">
                  Para
                </span>
                <span className="block pt-1 text-base font-medium text-ink">{quote.client.fullName}</span>
                {quote.client.address ? (
                  <span className="block text-xs leading-5 text-muted">
                    {quote.client.address}
                    <br />
                    {`${quote.client.postalCode ?? ''} ${quote.client.city ?? ''}`.trim()}
                  </span>
                ) : null}
              </div>
            ) : null}

            <div className="min-w-[12rem] flex-1">
              <span className="text-xs text-muted">
                Trabajo
              </span>
              <span className="display block pt-0.5 text-xl text-ink">{quote.title}</span>
              {quote.startDatePlanned ? (
                <span className="num block text-xs text-muted">
                  {`Inicio previsto: ${formatSpanishDate(quote.startDatePlanned)}`}
                </span>
              ) : null}
            </div>
          </div>

          <div className="px-6 pt-6 pb-8 sm:px-10">
            {quote.groups.map((group) => (
              <section key={group.name} className="pb-6 last:pb-2">
                <div className="flex items-center border-b border-line pb-2">
                  <h2 className="text-base font-medium text-ink">
                    {group.name}
                  </h2>
                  <span aria-hidden="true" className="leader" />
                  <span className="num text-base font-medium text-ink">
                    {formatEuros(group.subtotal)}
                  </span>
                </div>

                {group.display === 'total_only'
                  ? null
                  : group.items.map((item) => <DocumentLine key={item.id} item={item} />)}
              </section>
            ))}

            <div className="flex items-center border-t border-ink/80 pt-4">
              <span className="text-base font-medium text-ink">Suma de los trabajos</span>
              <span aria-hidden="true" className="leader" />
              <span className="num text-lg font-medium text-ink">
                {formatEuros(quote.totals.baseTotal)}
              </span>
            </div>
          </div>
        </article>

        {quote.extras.length > 0 ? (
          <Extras token={token} extras={quote.extras} editable={open} />
        ) : null}

        <section className="flex flex-wrap items-end gap-6 rounded-xl border border-line bg-surface px-6 py-6 shadow-card sm:px-8">
          <div className="flex-1">
            <span className="text-sm text-muted">
              {quote.extras.length > 0 ? 'Total con lo que has marcado' : 'Total'}
            </span>
            <span className="display num block pt-1 text-3xl text-ink sm:text-4xl">
              {formatEuros(payable)}
            </span>
            {quote.totals.vatRate === null ? (
              <span className="block pt-2 text-xs text-muted">IVA no incluido</span>
            ) : (
              <span className="num block pt-2 text-xs text-muted">
                {`Base imponible ${formatEuros(quote.totals.grandTotal)} · IVA ${formatVatRate(quote.totals.vatRate)} ${formatEuros(quote.totals.vatTotal)}`}
              </span>
            )}
          </div>

          <a
            href={`/q/${token}/pdf`}
            className="flex h-10 items-center gap-2 rounded-lg border border-line bg-surface px-4 text-sm font-medium text-ink shadow-card transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M8 2.6v7.2" />
              <path d="M5.2 7l2.8 2.8L10.8 7" />
              <path d="M2.8 11.4v1.2a.8.8 0 0 0 .8.8h8.8a.8.8 0 0 0 .8-.8v-1.2" />
            </svg>
            Descargar en PDF
          </a>
        </section>

        {quote.clientNotes ? (
          <section className="rounded-xl border border-line bg-surface p-6 shadow-card sm:px-8">
            <h2 className="text-lg font-medium text-ink">Condiciones</h2>
            <p className="pt-2 text-sm leading-6 whitespace-pre-line text-ink-soft">
              {quote.clientNotes}
            </p>
          </section>
        ) : null}

        {open ? (
          <QuoteResponse token={token} total={payable} vatIncluded={quote.totals.vatRate !== null} />
        ) : null}

        {quote.status === 'accepted' ? (
          <section className="rounded-xl border border-success/40 bg-success-soft p-6 sm:px-8">
            <h2 className="text-lg font-medium text-success">Presupuesto aceptado</h2>
            <p className="pt-1.5 text-sm text-ink-soft">
              {quote.signedName
                ? `Firmado por ${quote.signedName} el ${formatSpanishDate(quote.signedAt?.slice(0, 10) ?? null)}.`
                : 'Aceptado.'}
              {' Nos pondremos en contacto contigo para concretar fechas.'}
            </p>
          </section>
        ) : null}

        {quote.status === 'rejected' ? (
          <section className="rounded-xl border border-line bg-surface p-6 shadow-card sm:px-8">
            <h2 className="text-lg font-medium text-ink">Respuesta enviada</h2>
            <p className="pt-1.5 text-sm text-muted">
              Has dicho que no te interesa. Gracias por contestar; si cambias de idea, escríbenos.
            </p>
            {quote.rejectionReason ? (
              <p className="pt-2 text-sm text-ink-soft">«{quote.rejectionReason}»</p>
            ) : null}
          </section>
        ) : null}

        {quote.company.quoteFooter ? (
          <p className="mx-auto max-w-xl pb-4 text-center text-xs text-muted">{quote.company.quoteFooter}</p>
        ) : null}
      </div>
    </main>
  )
}

/**
 * One line of a group the client sees in full, or without prices. In a group
 * shown without prices the function sent no price at all (0019), so there is
 * nothing to print but the quantity.
 */
function DocumentLine({ item }: { item: PublicQuoteItem }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 border-b border-line-soft py-2.5 last:border-0">
      <span className="min-w-[10rem] flex-1 text-sm text-ink">
        {item.name}
        {item.description ? <span className="block text-xs text-muted">{item.description}</span> : null}
      </span>
      <span className="num w-24 text-right text-xs text-muted">
        {`${formatQuantity(item.quantity)} ${UNIT_LABELS[item.unit]}`}
      </span>
      {item.unitPrice !== null && item.lineTotal !== null ? (
        <>
          <span className="num w-24 text-right text-xs text-muted">
            {formatEuros(item.unitPrice)}
            {item.discountPct ? (
              <span className="block text-xs text-warn">{`dto. ${formatPercent(item.discountPct)}`}</span>
            ) : null}
          </span>
          <span className="num w-24 text-right text-sm text-ink">{formatEuros(item.lineTotal)}</span>
        </>
      ) : null}
    </div>
  )
}
