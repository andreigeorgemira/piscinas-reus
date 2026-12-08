import Link from 'next/link'
import { plural } from '@/lib/plural'
import type { PriceBook } from '@/lib/price-book/queries'

/**
 * The price books as cards. A book is opened to be worked on, so the whole card
 * is the way in; renaming and deleting stay in the table view, where each row
 * carries its own controls.
 */
export function PriceBookCards({ books }: { books: PriceBook[] }) {
  return (
    <>
      {books.map((book) => (
        <li key={book.id}>
          <Link
            href={`/admin/price-books/${book.id}`}
            className="group flex h-full flex-col gap-4 rounded-xl border border-line bg-surface p-5 shadow-card transition-[border-color,box-shadow] hover:border-faint/60 hover:shadow-pop focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <div className="flex min-w-0 flex-col gap-1">
              <h3 className="truncate text-base font-medium text-ink">{book.name}</h3>
              <p className={`line-clamp-2 text-sm ${book.description ? 'text-muted' : 'text-faint'}`}>
                {book.description ?? 'Sin descripción'}
              </p>
            </div>
            <div className="mt-auto flex items-center justify-between gap-3 border-t border-line-soft pt-3 text-xs">
              <span className="num truncate text-muted">
                {plural(book.groupCount, 'grupo', 'grupos')} · {plural(book.itemCount, 'concepto', 'conceptos')}
              </span>
              <span
                aria-hidden="true"
                className="flex shrink-0 items-center gap-1 text-muted transition-colors group-hover:text-accent"
              >
                Abrir
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6 3.6 10.4 8 6 12.4" />
                </svg>
              </span>
            </div>
          </Link>
        </li>
      ))}
    </>
  )
}
