import Link from 'next/link'
import { getProductName } from '@/lib/env'

/**
 * The public home, until the product has a site of its own: its name and the
 * way in. The product's name, not a company's -- many companies sign in here,
 * and none of them is the visitor's yet.
 */
export default function HomePage() {
  const shown = getProductName()

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-shell p-8 text-center">
      <div className="flex flex-col gap-2">
        <h1 className="display text-4xl text-ink">{shown}</h1>
        <p className="text-base text-muted">Sitio en construcción</p>
      </div>
      <Link
        href="/login"
        className="flex h-10 items-center rounded-lg border border-line bg-surface px-4 text-base font-medium text-ink shadow-card transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        Acceso
      </Link>
    </main>
  )
}
