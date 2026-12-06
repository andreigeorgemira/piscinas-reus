import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { HEADER_BUTTON_CLASS, HEADER_PRIMARY_BUTTON_CLASS } from '@/app/admin/price-book/ui'
import { StatusBadge } from '@/app/admin/quotes/status-badge'
import { requireStaff } from '@/lib/auth/require-staff'
import { listClientOptions } from '@/lib/clients/queries'
import { getBookCatalogue, listPriceBooks } from '@/lib/price-book/queries'
import { buildBoard } from '@/lib/quotes/board'
import { publicQuoteUrl } from '@/lib/quotes/public'
import { getQuote } from '@/lib/quotes/queries'
import { roundMoney } from '@/lib/money'
import { plural } from '@/lib/plural'
import { documentSections, presentationOrder } from '@/lib/quotes/presentation'
import { frozenReason, isEditable } from '@/lib/quotes/status'
import { lineTotal } from '@/lib/quotes/totals'
import { BookSelect } from '@/app/admin/quotes/book-select'
import { QuoteMenu, SendQuoteButton } from '@/app/admin/quotes/quote-menu'
import { GroupCard } from './group-card'
import { PresentationBoard, type PresentationSection } from './presentation-board'
import { QuoteDetailsButton } from './quote-details'
import { QuoteTotalsBar } from './quote-totals'
import { SaveNowButton } from './save-now'

export const metadata: Metadata = { title: 'Presupuesto' }

/**
 * How many concepts a book may hold before its groups arrive folded.
 *
 * Same threshold and same reasoning as the price book's own screen: past this,
 * mounting every row costs more than it gives, and a folded group is a one-line
 * summary of itself. Groups the quote already uses open regardless -- they are
 * the quote.
 */
const FOLD_ABOVE = 300

/** The one way out of an empty board: a link, said quietly under the line. */
const EMPTY_LINK_CLASS =
  'text-sm text-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

/** Reads a query value that may legally arrive repeated (`?q=a&q=b`). */
function firstValue(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? ''
  return value ?? ''
}

/**
 * The presupuestador: one table that is the price book and the quote at once.
 *
 * Chosen from the mockups on 2026-09-21 over a search-and-add editor: staff did
 * not want to look a concept up and then find it again on a second list. So the
 * catalogue is the screen, a ticked concept is a line, and the quantity is typed
 * in the row that offered it. src/lib/quotes/board.ts holds the model and the
 * three things that make it survive a real quote (a concept twice, lines the
 * book cannot explain, and the catalogue's order as the document's order).
 *
 * Nothing here decides who may read or write any of it: RLS does
 * (0003_rls_policies.sql), requireStaff only turns a caller RLS would empty into
 * a redirect, and the freeze on a sent quote is a trigger
 * (0009_quote_immutability.sql). `editable` below only stops the screen from
 * offering controls whose save the database would refuse.
 */
export default async function QuoteEditorPage({
  params,
  searchParams,
}: PageProps<'/admin/quotes/[id]'>) {
  const { id } = await params
  const search = await searchParams

  const { supabase, companyId } = await requireStaff()

  const quote = await getQuote(supabase, companyId, id)
  if (!quote) {
    notFound()
  }

  const editable = isEditable(quote.status)

  const [books, clients] = await Promise.all([listPriceBooks(supabase, companyId), listClientOptions(supabase, companyId)])

  const requestedBook = firstValue(search.book)
  const book = books.find((candidate) => candidate.id === requestedBook) ?? books[0] ?? null

  const query = {
    book: book?.id ?? '',
    q: firstValue(search.q).trim(),
    chosen: firstValue(search.chosen) === '1',
    // The third way of looking at a quote: as the client will read it.
    presentation: firstValue(search.view) === 'presentation',
  }

  const base = `/admin/quotes/${id}`

  /** This screen's address with part of the query changed. Defaults stay out. */
  function href(changes: Partial<typeof query> = {}): string {
    const next = { ...query, ...changes }
    const params = new URLSearchParams()
    // The book rides in the URL even when it is the first one: the address of a
    // quote being written from the maintenance book is worth sending to someone.
    if (next.book && next.book !== books[0]?.id) params.set('book', next.book)
    if (next.q) params.set('q', next.q)
    if (next.chosen) params.set('chosen', '1')
    if (next.presentation) params.set('view', 'presentation')
    const queryString = params.toString()
    return queryString ? `${base}?${queryString}` : base
  }

  const catalogue = book
    ? await getBookCatalogue(supabase, book.id)
    : { groups: [], conceptCount: 0, capped: false }

  const sendable = {
    id: quote.id,
    reference: quote.reference,
    title: quote.title,
    status: quote.status,
    clientName: quote.client?.fullName ?? null,
    clientEmail: quote.client?.email ?? null,
    publicUrl: publicQuoteUrl(quote.accessToken),
  }

  const board = buildBoard({ groups: catalogue.groups }, quote.items, {
    search: query.q,
    onlyChosen: query.chosen,
  })

  const filtering = query.q !== '' || query.chosen

  // The document's groups, in the order positions give them (the editor keeps
  // positions in presentation order). Built only when that view is open.
  const presentationSections: PresentationSection[] = query.presentation
    ? documentSections(
        presentationOrder(
          [...quote.items].sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt)),
          quote.groups,
        ),
        quote.groups,
      ).map((section) => ({
        groupName: section.groupName,
        display: section.display,
        subtotal: roundMoney(section.lines.reduce((sum, line) => sum + lineTotal(line), 0)),
        lines: section.lines.map((line) => ({
          id: line.id,
          name: line.name,
          quantity: line.quantity,
          unit: line.unit,
          unitPrice: line.unitPrice,
          discountPct: line.discountPct,
          lineTotal: lineTotal(line),
        })),
      }))
    : []

  return (
    <>
      {/*
        PageHeader's frame, written out here because this screen's heading is
        two things at once. The <h1> stays the reference -- it is how the quote
        is filed, linked and found (the e2e suite reads it) -- but the title is
        what a person reads, so the title takes the display face and the
        reference sits beside it small and muted. Same height, padding and rule
        as every other header, so the strip still lines up across the seam.
      */}
      <header className="flex h-14 shrink-0 items-center gap-4 border-b border-line px-4 md:px-8">
        <div className="flex min-w-0 items-baseline gap-3">
          <h1 className="num shrink-0 text-sm text-muted">{quote.reference}</h1>
          {/* A span, not a <p>: globals.css gives <p> `text-wrap: pretty`
              unlayered, which beats `truncate` and wrapped long titles. */}
          <span className="display min-w-0 truncate text-xl text-ink md:text-2xl" title={quote.title}>
            {quote.title}
          </span>
        </div>

        <div className="hidden min-w-0 items-center gap-4 overflow-hidden pt-1 text-sm sm:flex">
          <StatusBadge status={quote.status} className="shrink-0" />
          {quote.client ? (
            <Link
              href={`/admin/clients/${quote.client.id}`}
              className="min-w-0 truncate text-ink-soft underline-offset-2 transition-colors hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {quote.client.fullName}
            </Link>
          ) : (
            /* Said out loud rather than left blank: this quote can be written
               and sent, and only acceptance will ask for a name. */
            <span className="shrink-0 text-muted">Sin cliente</span>
          )}
          {quote.validUntil ? (
            <span className="num hidden shrink-0 whitespace-nowrap text-muted lg:inline">{`válido hasta ${quote.validUntil.split('-').reverse().join('/')}`}</span>
          ) : null}
          {quote.project ? (
            <span className="num min-w-0 truncate text-muted">Proyecto {quote.project.reference}</span>
          ) : null}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Link href="/admin/quotes" className={HEADER_BUTTON_CLASS}>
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
              className="shrink-0 text-muted"
            >
              <path d="M9.8 3.6 5.4 8l4.4 4.4" />
            </svg>
            {/* The phone has the list one tap away in its own bar: the word
                goes, the name stays. */}
            <span className="max-sm:sr-only">Presupuestos</span>
          </Link>
        </div>
      </header>

      <div className="flex min-h-14 flex-wrap items-center gap-2 border-b border-line px-4 py-2 md:px-8">

        {/* A GET form, so the filter is in the address: linkable, and working
            before any JavaScript has loaded. */}
        <form
          action={base}
          className={`flex min-w-40 items-center gap-2 max-sm:w-full sm:max-w-64 sm:flex-1 ${query.presentation ? 'hidden' : ''}`}
        >
          {query.book && query.book !== books[0]?.id ? (
            <input type="hidden" name="book" value={query.book} />
          ) : null}
          {query.chosen ? <input type="hidden" name="chosen" value="1" /> : null}
          <div className="flex h-9 w-full items-center gap-2 rounded-lg border border-line bg-surface px-3 transition-colors focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/25">
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              className="shrink-0 text-muted"
              aria-hidden="true"
            >
              <circle cx="7.2" cy="7.2" r="4.4" />
              <path d="m10.6 10.6 2.8 2.8" />
            </svg>
            <input
              type="search"
              name="q"
              defaultValue={query.q}
              aria-label="Filtrar el tarifario y las líneas"
              placeholder="Filtrar por concepto o código"
              className="w-full bg-transparent text-sm outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
            />
          </div>
          <button type="submit" className="sr-only">
            Filtrar
          </button>
        </form>

        {/* The three ways of looking at the quote, first: they decide what the
            rest of the bar does. */}
        <div className="order-first flex max-w-full overflow-x-auto rounded-lg bg-surface-sunk p-0.5" role="group" aria-label="Vista">
          {(
            [
              { label: 'Todo el tarifario', to: { chosen: false, presentation: false }, on: !query.chosen && !query.presentation },
              { label: 'Solo el presupuesto', to: { chosen: true, presentation: false }, on: query.chosen && !query.presentation },
              { label: 'Presentación', to: { chosen: false, presentation: true }, on: query.presentation },
            ] as const
          ).map((tab) => (
            <Link
              key={tab.label}
              href={href(tab.to)}
              aria-current={tab.on ? 'true' : undefined}
              className={`flex h-8 shrink-0 items-center rounded-md px-3 text-sm font-medium whitespace-nowrap transition-[background-color,color,box-shadow] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent ${
                tab.on ? 'bg-surface text-ink shadow-card ring-1 ring-line' : 'text-muted hover:text-ink'
              }`}
            >
              {tab.label}
            </Link>
          ))}
        </div>

        {books.length > 1 && !query.presentation ? (
          <BookSelect
            books={books.map((candidate) => ({
              id: candidate.id,
              name: candidate.name,
              href: href({ book: candidate.id }),
            }))}
            value={book?.id ?? ''}
          />
        ) : null}

        <span className="ml-auto" />

        <QuoteDetailsButton quote={quote} clients={clients} editable={editable} />

        {/* The document as it leaves the office, in a tab of its own. */}
        <a href={`${base}/pdf`} target="_blank" rel="noreferrer" className={`${HEADER_BUTTON_CLASS} max-sm:w-9 max-sm:px-0`}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-muted">
            <path d="M9.4 2.4H4.6a1 1 0 0 0-1 1v9.2a1 1 0 0 0 1 1h6.8a1 1 0 0 0 1-1V5.4Z" />
            <path d="M9.4 2.4v3h3" />
          </svg>
          <span className="max-sm:sr-only">PDF</span>
        </a>

        {/* Nothing to save on a quote whose lines are frozen. */}
        {editable ? <SaveNowButton /> : null}

        <SendQuoteButton quote={sendable} className={HEADER_PRIMARY_BUTTON_CLASS} />

        <QuoteMenu
          size="md"
          quote={{ ...sendable, lineCount: quote.items.length, projectReference: quote.project?.reference ?? null }}
        />
      </div>

      {/*
        `relative` is load-bearing, not decoration. Tailwind's `sr-only` is
        `position: absolute`, and an absolutely positioned element is clipped by
        its CONTAINING BLOCK, not by whatever scrolls: with no positioned
        ancestor, every hidden label in every row was placed against the document
        and stretched it to the height of the whole catalogue -- a page-tall empty
        scrollbar next to a screen that fits. Giving the scrolling box a
        containing block keeps them inside it.
      */}
      {/*
        What the client did with it, where the office will look for it: on the
        quote itself, not only as a status in a list. A signature is the end of
        this document's life and deserves more than a badge.
      */}
      {/*
        Why the inputs below are greyed out, said once, where the eye goes first.
        Without it a sent quote looked like a broken editor.
      */}
      {!editable ? (
        <p className="border-b border-line bg-surface-sunk px-4 py-2 text-xs text-muted md:px-8">
          {frozenReason(quote.status)}
        </p>
      ) : null}

      {quote.status === 'accepted' ? (
        <p className="flex flex-wrap items-center gap-2 border-b border-success/30 bg-success-soft px-4 py-2 text-xs text-success md:px-8">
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
            <path d="m3.2 8.4 3.2 3.2 6.4-6.8" />
          </svg>
          {quote.signedName
            ? `Firmado por ${quote.signedName}${
                quote.signedAt ? ` el ${quote.signedAt.slice(0, 10).split('-').reverse().join('/')}` : ''
              } desde el enlace`
            : 'Aceptado'}
          {quote.project ? (
            <span className="num text-success/80">{`Proyecto ${quote.project.reference}`}</span>
          ) : null}
        </p>
      ) : null}

      {quote.status === 'rejected' ? (
        <p className="flex flex-wrap items-center gap-2 border-b border-line bg-surface-sunk px-4 py-2 text-xs text-muted md:px-8">
          El cliente lo rechazó
          {quote.respondedAt
            ? ` el ${quote.respondedAt.slice(0, 10).split('-').reverse().join('/')}`
            : ''}
          .
          {quote.rejectionReason ? (
            <span className="text-ink-soft">«{quote.rejectionReason}»</span>
          ) : null}
        </p>
      ) : null}

      <div className="relative min-h-0 flex-1 overflow-y-auto p-4 md:p-8">
        {catalogue.capped ? (
          <p className="mb-4 rounded-lg border border-warn/40 bg-warn-soft px-4 py-2 text-xs text-warn">
            Este tarifario tiene {catalogue.conceptCount} conceptos y la pantalla muestra los
            primeros 1000. Filtra para llegar al resto; las líneas que ya tiene el presupuesto se
            siguen viendo todas.
          </p>
        ) : null}

        {query.presentation ? (
          <PresentationBoard
            quoteId={quote.id}
            sections={presentationSections}
            extrasCount={quote.items.filter((item) => item.isRecommended).length}
            editable={editable}
          />
        ) : board.sections.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-16 text-center">
            <p className="text-sm text-muted">
              {books.length === 0
                ? 'No hay ningún tarifario todavía'
                : filtering
                  ? 'Nada coincide con el filtro'
                  : 'Este tarifario está vacío'}
            </p>
            {books.length === 0 ? (
              <Link href="/admin/price-books" className={EMPTY_LINK_CLASS}>
                Crear el primer tarifario
              </Link>
            ) : filtering ? (
              <Link href={href({ q: '', chosen: false })} className={EMPTY_LINK_CLASS}>
                Ver el tarifario entero
              </Link>
            ) : (
              <Link href={`/admin/price-books/${book?.id ?? ''}`} className={EMPTY_LINK_CLASS}>
                Añadir conceptos a {book?.name}
              </Link>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {board.sections.map((section) => (
              <GroupCard
                key={section.key}
                quoteId={quote.id}
                section={section}
                editable={editable}
                startOpen={filtering || section.lineCount > 0 || board.conceptCount <= FOLD_ABOVE}
              />
            ))}
          </div>
        )}
      </div>

      <QuoteTotalsBar
        totals={quote.totals}
        summary={
          query.presentation
            ? `${plural(
                presentationSections.reduce((sum, section) => sum + section.lines.length, 0),
                'línea',
                'líneas',
              )} en ${plural(presentationSections.length, 'grupo', 'grupos')}`
            : `${plural(board.lineCount, 'línea', 'líneas')} en ${plural(board.sectionsWithLines, 'grupo', 'grupos')}`
        }
      />
    </>
  )
}
