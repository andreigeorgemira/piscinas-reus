import type { Metadata } from 'next'
import { FormSection } from '@/app/admin/form-section'
import { PageHeader } from '@/app/admin/page-header'
import { requireStaff } from '@/lib/auth/require-staff'
import { listPendingInvitations, listTeam } from '@/lib/team/queries'
import { InvitationList } from './invitation-list'
import { InviteForm } from './invite-form'
import { MemberList } from './member-list'

export const metadata: Metadata = { title: 'Equipo' }

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

/** Who works in the company, who has been invited, and the way to invite more. */
export default async function TeamPage() {
  const { supabase, companyId, userId } = await requireStaff('admin')
  const [members, invitations] = await Promise.all([
    listTeam(supabase, companyId),
    listPendingInvitations(supabase, companyId),
  ])

  const meta = [
    count(members.length, 'persona', 'personas'),
    invitations.length > 0 ? count(invitations.length, 'invitación pendiente', 'invitaciones pendientes') : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <>
      <PageHeader title="Equipo" meta={meta} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="w-full max-w-5xl px-4 py-6 md:px-8 md:py-8">
          <FormSection
            title="Invitar"
            description="Llega un correo con un enlace personal que caduca en 14 días. Equipo lleva clientes, presupuestos y tarifas; un administrador, además, Ajustes y el equipo."
            bodyClassName="flex flex-col"
          >
            <InviteForm />
          </FormSection>

          <FormSection
            title="Personas"
            description="Quien está aquí entra en el panel de esta empresa. Quitar a alguien no borra lo que hizo."
            bodyClassName="flex flex-col"
          >
            <MemberList members={members} currentUserId={userId} />
          </FormSection>

          {invitations.length > 0 ? (
            <FormSection
              title="Pendientes"
              description="Invitaciones enviadas que nadie ha aceptado todavía. Reenviar manda un enlace nuevo y anula el anterior."
              bodyClassName="flex flex-col"
            >
              <InvitationList invitations={invitations} />
            </FormSection>
          ) : null}
        </div>
      </div>
    </>
  )
}
