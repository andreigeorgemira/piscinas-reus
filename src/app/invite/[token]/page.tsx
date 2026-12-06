import type { Metadata } from 'next'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { ROLE_LABELS } from '@/lib/auth/company-context'
import { getProductName } from '@/lib/env'
import { isInvitationToken, isSameAddress, parseInvitationPreview } from '@/lib/invitations/preview'
import { createServerSupabaseClient } from '@/lib/supabase/server'
import { acceptInvitation, createAccountAndJoin, signOutForInvitation } from './actions'
import { AcceptForm, CreateAccountForm } from './join-forms'

export const metadata: Metadata = {
  title: 'Invitación',
  // A link with a token in it is personal: keep it out of every index.
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
}

const LINK_CLASS =
  'font-medium text-ink underline decoration-line underline-offset-4 hover:decoration-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

function Frame({ title, lead, children }: { title: string; lead: ReactNode; children?: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas p-6">
      <div className="flex w-full max-w-sm flex-col gap-8">
        <div className="flex flex-col gap-2">
          <span className="display pb-6 text-xl text-ink">{getProductName()}</span>
          <h1 className="display text-2xl text-ink">{title}</h1>
          <p className="text-base text-muted">{lead}</p>
        </div>
        {children}
      </div>
    </main>
  )
}

/**
 * Where an invitation email lands. Three people can arrive here: the invited
 * person already signed in, someone signed in as somebody else, and someone
 * with no session -- who may or may not have an account yet.
 */
export default async function InvitePage({ params }: PageProps<'/invite/[token]'>) {
  const { token } = await params
  const supabase = await createServerSupabaseClient()

  const invitation = isInvitationToken(token)
    ? parseInvitationPreview((await supabase.rpc('invitation_preview', { p_token: token })).data)
    : null

  if (!invitation) {
    return (
      <Frame
        title="Esta invitación ya no sirve"
        lead="El enlace ha caducado, ya se usó o se ha retirado. Pide a quien te invitó que te envíe otro."
      >
        <Link href="/login" className={`${LINK_CLASS} text-sm`}>
          Ir al acceso
        </Link>
      </Frame>
    )
  }

  const {
    data: { user },
  } = await supabase.auth.getUser()
  const title = `Únete a ${invitation.companyName}`
  const lead = (
    <>
      Te han invitado como {ROLE_LABELS[invitation.role]} con <span className="text-ink">{invitation.email}</span>
    </>
  )

  if (user && isSameAddress(user.email, invitation.email)) {
    return (
      <Frame title={title} lead={lead}>
        <AcceptForm action={acceptInvitation.bind(null, token)} companyName={invitation.companyName} />
      </Frame>
    )
  }

  if (user) {
    return (
      <Frame title={title} lead={lead}>
        <div className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-5 shadow-card">
          <p className="text-sm text-ink-soft">
            Has entrado como <span className="text-ink">{user.email}</span>. Para aceptar, sal y entra con{' '}
            {invitation.email}.
          </p>
          <form action={signOutForInvitation.bind(null, token)}>
            <button
              type="submit"
              className="flex h-9 items-center rounded-lg border border-line bg-surface px-3.5 text-sm font-medium text-ink shadow-card transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Salir de esta cuenta
            </button>
          </form>
        </div>
      </Frame>
    )
  }

  const loginHref = `/login?next=${encodeURIComponent(`/invite/${token}`)}`
  return (
    <Frame title={title} lead={lead}>
      <CreateAccountForm action={createAccountAndJoin.bind(null, token)} email={invitation.email} />
      <p className="text-sm text-muted">
        ¿Ya tienes cuenta con este correo?{' '}
        <Link href={loginHref} className={LINK_CLASS}>
          Entra y acepta
        </Link>
      </p>
    </Frame>
  )
}
