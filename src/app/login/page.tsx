import type { Metadata } from 'next'
import { getProductName } from '@/lib/env'
import { safeNextPath } from '@/lib/safe-next-path'
import { LoginForm } from './login-form'
import { QuoteSheet } from './quote-sheet'

export const metadata: Metadata = { title: 'Acceso' }

/**
 * The way in for every company that uses the product, so the screen carries
 * the product's name, not a company's: before sign-in there is no company in
 * context, and reading one with the service role would show a stranger some
 * other business's name.
 */
export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  const { next } = await searchParams
  const product = getProductName()

  return (
    <main className="grid min-h-screen bg-canvas lg:grid-cols-[1.05fr_1fr]">
      {/* The product half: its name, one line on what it is for, and a
          signed quote rising from the foot of it. Decorative only --
          everything a screen reader needs is in the form beside it. */}
      <section
        aria-hidden="true"
        className="relative hidden flex-col overflow-hidden bg-shell px-12 pt-10 lg:flex"
      >
        <span className="display text-xl text-ink">{product}</span>
        <div className="flex max-w-xl flex-col gap-4 pt-16">
          <p className="display text-4xl text-ink">Presupuestos que el cliente firma desde el móvil</p>
          <p className="max-w-md text-lg text-muted">Tarifarios, presupuestos y la firma del cliente en un solo sitio</p>
        </div>
        <div className="mt-auto -mb-6 pt-12">
          <QuoteSheet />
        </div>
      </section>

      <section className="flex items-center justify-center p-6">
        <div className="flex w-full max-w-sm flex-col gap-8">
          <div className="flex flex-col gap-2">
            <span className="display pb-6 text-xl text-ink lg:hidden">{product}</span>
            <h1 className="display text-2xl text-ink">Acceso</h1>
            <p className="text-base text-muted">Entra con tu correo y contraseña</p>
          </div>
          <LoginForm nextPath={safeNextPath(next)} />
        </div>
      </section>
    </main>
  )
}
