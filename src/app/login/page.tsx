import type { Metadata } from 'next'
import { safeNextPath } from '@/lib/safe-next-path'
import { BrandMark } from '@/components/ui/brand-mark'
import { readTradeName } from '@/lib/settings/brand'
import { createAdminSupabaseClient } from '@/lib/supabase/admin'
import { LoginForm } from './login-form'
import { QuoteSheet } from './quote-sheet'

export const metadata: Metadata = { title: 'Acceso' }

/**
 * The company's name for the sign-in screen, read with the service role: the
 * visitor has no session yet and company_settings is staff-only. One column of
 * one row, never a secret -- it is printed on every quote.
 */
async function tradeName(): Promise<string | null> {
  try {
    return await readTradeName(createAdminSupabaseClient())
  } catch {
    return null
  }
}

export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  const { next } = await searchParams
  const name = (await tradeName()) ?? 'Panel de gestión'

  return (
    <main className="grid min-h-screen bg-canvas lg:grid-cols-[1.05fr_1fr]">
      {/* The company half: the name, one line on what the panel is for, and
          a signed quote rising from the foot of it. Decorative only --
          everything a screen reader needs is in the form beside it. */}
      <section
        aria-hidden="true"
        className="relative hidden flex-col overflow-hidden bg-shell px-12 pt-10 lg:flex"
      >
        <div className="flex items-center gap-2.5">
          <BrandMark name={name} size="sm" />
          <span className="text-base font-medium text-ink">{name}</span>
        </div>
        <div className="flex max-w-xl flex-col gap-4 pt-16">
          <p className="display text-4xl text-ink">Presupuestos que el cliente firma desde el móvil</p>
          <p className="max-w-md text-lg text-muted">Tarifarios, presupuestos y la firma del cliente en un solo sitio</p>
        </div>
        <div className="mt-auto -mb-6 pt-12">
          <QuoteSheet tradeName={name} />
        </div>
      </section>

      <section className="flex items-center justify-center p-6">
        <div className="flex w-full max-w-sm flex-col gap-8">
          <div className="flex flex-col gap-2">
            <span className="pb-4 lg:hidden">
              <BrandMark name={name} size="lg" />
            </span>
            <h1 className="display text-2xl text-ink">Acceso</h1>
            <p className="text-base text-muted">Entra con tu correo y contraseña</p>
          </div>
          <LoginForm nextPath={safeNextPath(next)} />
        </div>
      </section>
    </main>
  )
}
