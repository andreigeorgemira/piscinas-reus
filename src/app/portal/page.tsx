import type { Metadata } from 'next'
import Link from 'next/link'
import { signOut } from '@/app/auth/actions'
import {
  listPortalProjects,
  listPortalQuotes,
  PORTAL_QUOTE_STATUS_LABELS,
  PROJECT_STATUS_LABELS,
} from '@/lib/portal/queries'
import { formatEuros } from '@/lib/price-book/decimal'
import { formatSpanishDate } from '@/lib/quotes/public'
import { createServerSupabaseClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'Mi área' }

/**
 * A quote's state as the admin screens say it: a dot and the word. Declined is
 * the client's own answer, so it reads as settled rather than as an alarm.
 */
const STATUS_DOT = {
  sent: 'bg-accent',
  accepted: 'bg-success',
  rejected: 'bg-faint',
} as const

const SECTION_CLASS = 'overflow-hidden rounded-xl border border-line bg-surface shadow-card'
const SECTION_TITLE_CLASS = 'border-b border-line-soft px-5 py-4 text-base font-medium text-ink'
const EMPTY_CLASS = 'px-5 py-10 text-center text-sm text-muted'

/**
 * The client's own area: the quotes they have been sent and the work that came
 * of them. Each quote opens its own page (/q/<token>), where it is read,
 * chosen, signed or declined -- this screen lists, it does not duplicate that.
 */
export default async function PortalHomePage() {
  const supabase = await createServerSupabaseClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const [quotes, projects] = await Promise.all([listPortalQuotes(supabase), listPortalProjects(supabase)])

  return (
    <main className="min-h-screen bg-canvas px-4 py-8 text-ink sm:py-12">
      <div className="mx-auto flex w-full max-w-[52rem] flex-col gap-6">
        <header className="flex items-end justify-between gap-4 pb-2">
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="display text-3xl text-ink">Mi área</h1>
            <p className="truncate text-sm text-muted">Sesión iniciada como {user?.email}</p>
          </div>
          <form action={signOut}>
            <button
              type="submit"
              className="flex h-9 items-center rounded-lg border border-line bg-surface px-3.5 text-sm font-medium text-ink shadow-card transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Salir
            </button>
          </form>
        </header>

        <section aria-labelledby="portal-quotes" className={SECTION_CLASS}>
          <h2 id="portal-quotes" className={SECTION_TITLE_CLASS}>
            Tus presupuestos
          </h2>
          {quotes.length === 0 ? (
            <p className={EMPTY_CLASS}>Todavía no te hemos enviado ningún presupuesto</p>
          ) : (
            <ul>
              {quotes.map((quote) => (
                <li key={quote.id} className="border-b border-line-soft last:border-0">
                  {/*
                    Who and what on the left, where it stands in the middle, the
                    money on the right edge where the eye goes down a column of it.
                  */}
                  <Link
                    href={`/q/${quote.accessToken}`}
                    className="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4 transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                  >
                    <span className="flex min-w-48 flex-1 flex-col gap-0.5">
                      <span className="truncate text-xs text-muted">
                        <span className="num">{quote.reference}</span>
                        {quote.companyName ? ` · ${quote.companyName}` : null}
                      </span>
                      <span className="text-sm font-medium text-ink">{quote.title}</span>
                    </span>
                    <span className="flex flex-col gap-0.5 sm:w-44">
                      <span className="inline-flex items-center gap-1.5 text-xs text-ink-soft">
                        <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${STATUS_DOT[quote.status]}`} />
                        {PORTAL_QUOTE_STATUS_LABELS[quote.status]}
                      </span>
                      {quote.status === 'sent' && quote.validUntil ? (
                        <span className="num pl-3 text-xs text-muted">
                          {`Válido hasta el ${formatSpanishDate(quote.validUntil)}`}
                        </span>
                      ) : null}
                    </span>
                    <span className="num ml-auto flex w-32 flex-col gap-0.5 text-right">
                      <span className="text-sm font-medium text-ink">{formatEuros(quote.total)}</span>
                      <span className="text-xs text-muted">
                        {quote.vatIncluded ? 'IVA incluido' : 'IVA no incluido'}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="portal-projects" className={SECTION_CLASS}>
          <h2 id="portal-projects" className={SECTION_TITLE_CLASS}>
            Tus obras
          </h2>
          {projects.length === 0 ? (
            <p className={EMPTY_CLASS}>Cuando aceptes un presupuesto, la obra aparecerá aquí</p>
          ) : (
            <ul>
              {projects.map((project) => (
                <li
                  key={project.id}
                  className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-line-soft px-5 py-4 last:border-0"
                >
                  <span className="flex min-w-48 flex-1 flex-col gap-0.5">
                    <span className="truncate text-xs text-muted">
                      <span className="num">{project.reference}</span>
                      {project.companyName ? ` · ${project.companyName}` : null}
                    </span>
                    <span className="text-sm font-medium text-ink">{project.name}</span>
                  </span>
                  <span className="flex flex-col gap-0.5 sm:w-44">
                    <span className="text-xs text-ink-soft">{PROJECT_STATUS_LABELS[project.status]}</span>
                    {project.startDatePlanned ? (
                      <span className="num text-xs text-muted">
                        {`Inicio previsto: ${formatSpanishDate(project.startDatePlanned)}`}
                      </span>
                    ) : null}
                  </span>
                  {/* The width of the quotes' amount column, so both lists' states line up. */}
                  <span aria-hidden="true" className="hidden w-32 sm:block" />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  )
}
