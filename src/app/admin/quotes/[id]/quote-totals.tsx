import { Tooltip } from '@/components/ui/tooltip'
import { formatEuros } from '@/lib/price-book/decimal'
import type { QuoteTotals as Totals } from '@/lib/quotes/queries'
import { formatVatRate } from '@/lib/vat'

/**
 * What the quote comes to, along the bottom of the editor.
 *
 * Every figure in one run at the right end, reading left to right the way the
 * arithmetic does -- base, extras, cost, margin, total -- and the total last and
 * largest. Split across the bar, with base on one side and the total on the
 * other, it read as two unrelated groups of numbers.
 *
 * Cost and margin sit behind a thin rule with an info mark rather than a label:
 * the two of them are the only figures here a client never sees, which is worth
 * being able to check and not worth a word of chrome on every screen.
 *
 * Every figure is computed by the quote_totals view (0005_quote_totals.sql),
 * never stored and never added up here: the PDF, the client's page and this bar
 * read the same arithmetic, so they cannot disagree. Coste and Margen appear on
 * no screen a client can reach, and what keeps them there is the database -- the
 * client-facing views omit the columns -- not this component.
 */
export function QuoteTotalsBar({ totals, summary }: { totals: Totals; summary: string }) {
  return (
    // A named region rather than a <footer>: inside the admin's <main> a footer
    // is not a landmark, and this bar is what staff (and the tests) look for.
    <section
      aria-label="Totales del presupuesto"
      className="flex h-16 shrink-0 items-end gap-6 overflow-x-auto border-t border-line bg-surface px-4 pb-3 md:px-8 [&>*]:shrink-0"
    >
      {/* What the bar is counting, at the end the numbers leave free. On a
          phone the room goes to the figures instead. */}
      <span className="num mr-auto hidden pb-0.5 text-xs text-muted sm:block">{summary}</span>

      <Figure label="Base" value={formatEuros(totals.baseTotal)} />

      {totals.recommendedTotal > 0 ? (
        <Figure
          label="Extras opcionales"
          value={formatEuros(totals.recommendedTotal)}
          tone="muted"
          note="Fuera del total hasta que el cliente los marque"
        />
      ) : null}

      {totals.selectedExtrasTotal > 0 ? (
        <Figure label="Extras marcados" value={formatEuros(totals.selectedExtrasTotal)} />
      ) : null}

      {/* Green would say nothing on a margin that is simply there; red on a
          margin below zero says the quote sells at a loss. */}
      <div className="flex items-end gap-4 border-l border-line-soft pl-6">
        <Figure label="Coste" value={formatEuros(totals.costTotal)} />
        <Figure
          label="Margen"
          value={formatEuros(totals.margin)}
          tone={totals.margin < 0 ? 'danger' : 'plain'}
        />
        <Tooltip label="El coste y el margen no salen en el PDF ni en el enlace del cliente.">
          <span
            tabIndex={0}
            role="note"
            aria-label="El coste y el margen no salen en el PDF ni en el enlace del cliente."
            className="mb-0.5 flex size-5 shrink-0 cursor-default items-center justify-center rounded-md text-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <circle cx="8" cy="8" r="5.6" />
              <path d="M8 7.4v3.4" />
              <path d="M8 5.2h.01" />
            </svg>
          </span>
        </Tooltip>
      </div>

      {totals.vatRate !== null ? (
        <Figure label={`IVA ${formatVatRate(totals.vatRate)}`} value={formatEuros(totals.vatTotal)} />
      ) : null}

      {/* The one figure the screen is about: in the display face, first on a
          phone where the rest has to be scrolled to. */}
      <div className="flex flex-col pl-2 max-sm:order-first max-sm:pl-0">
        <span className="text-xs text-muted">
          {totals.vatRate === null ? 'Total sin IVA' : 'Total con IVA'}
        </span>
        <span className="display num text-2xl text-ink">
          {formatEuros(totals.vatRate === null ? totals.grandTotal : totals.totalWithVat)}
        </span>
      </div>
    </section>
  )
}

function Figure({
  label,
  value,
  tone = 'plain',
  note,
}: {
  label: string
  value: string
  tone?: 'plain' | 'muted' | 'danger'
  note?: string
}) {
  const colour = tone === 'muted' ? 'text-muted' : tone === 'danger' ? 'text-danger' : 'text-ink'

  return (
    <div className="flex flex-col pb-0.5">
      <span className="text-xs text-muted">{label}</span>
      <span className={`num text-base ${colour}`}>{value}</span>
      {note ? <span className="text-2xs text-faint">{note}</span> : null}
    </div>
  )
}
