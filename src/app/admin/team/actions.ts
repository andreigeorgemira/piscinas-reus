'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { CompanyRole } from '@/lib/auth/company-context'
import { requireStaff, type StaffContext } from '@/lib/auth/require-staff'
import { buildInvitationEmail } from '@/lib/email/invitation-email'
import { sendEmail } from '@/lib/email/send'
import { getProductName, getSiteUrl } from '@/lib/env'
import { issueInvitationToken } from '@/lib/invitations/service'
import { readTradeName } from '@/lib/settings/brand'
import type { InviteState, RowActionResult } from './state'

/**
 * The Equipo screen's writes. Each one is a call to a 0022_team.sql function
 * that checks the caller's role in the company itself; requireStaff('admin')
 * in front of it only keeps staff from reaching code they could not use.
 */

const TEAM_PATH = '/admin/team'
const assignableRole = z.enum(['admin', 'staff'])
const uuid = z.uuid()

const inviteSchema = z.object({
  email: z.email('Escribe un correo válido.').max(254, 'Escribe un correo válido.'),
  role: assignableRole,
})

/** The database's refusals, said for this screen. Anything else is logged and kept generic. */
function describeTeamError(error: { code?: string; message: string }, fallback: string): string {
  if (error.code === '42501') {
    return error.message.includes('propietario')
      ? 'Esa dirección tiene pendiente una invitación de propietario.'
      : 'No tienes permiso para hacer esto en esta empresa.'
  }
  if (error.code === '54000') return 'Hay demasiadas invitaciones pendientes. Retira alguna antes de invitar a más gente.'
  if (error.code === 'P0002') return 'Esa invitación ya no está pendiente.'
  console.error('team action failed', { code: error.code, message: error.message })
  return fallback
}

/**
 * Emails a fresh link for an invitation the caller has just made or chosen.
 * The token goes from the service role straight into the email and is not
 * kept, logged or returned.
 */
async function emailInvitation(
  staff: StaffContext,
  invitation: { id: string; email: string; role: CompanyRole },
): Promise<InviteState> {
  const issued = await issueInvitationToken(invitation.id)
  if (!issued.ok) {
    return {
      error:
        issued.reason === 'limit'
          ? 'Esta empresa ya ha enviado hoy todas las invitaciones que puede. La invitación queda pendiente: reenvíala mañana.'
          : 'No se ha podido preparar la invitación. Inténtalo de nuevo.',
    }
  }

  const [{ data: profile }, { data: me }, companyName] = await Promise.all([
    staff.supabase.from('profiles').select('full_name').eq('id', staff.userId).maybeSingle(),
    staff.supabase.auth.getUser(),
    readTradeName(staff.supabase, staff.companyId),
  ])
  const email = buildInvitationEmail({
    companyName: companyName ?? 'tu empresa',
    inviterName: (profile as { full_name: string | null } | null)?.full_name ?? null,
    role: invitation.role,
    url: new URL(`/invite/${issued.token}`, getSiteUrl()).toString(),
    productName: getProductName(),
  })
  const sent = await sendEmail({ to: invitation.email, ...email, replyTo: me.user?.email ?? undefined })

  if (!sent.ok) {
    return {
      error: null,
      notice: {
        tone: 'warning',
        text: `La invitación a ${invitation.email} está creada, pero el correo no salió: ${sent.error} Usa «Reenviar» para intentarlo otra vez.`,
      },
    }
  }
  if (sent.skipped) {
    return {
      error: null,
      notice: {
        tone: 'warning',
        text: `La invitación a ${invitation.email} está creada, pero este servidor no envía correo (falta RESEND_API_KEY). Reenvíala cuando esté configurado.`,
      },
    }
  }
  return { error: null, notice: { tone: 'success', text: `Invitación enviada a ${invitation.email}.` } }
}

export async function inviteMember(_previous: InviteState, formData: FormData): Promise<InviteState> {
  const staff = await requireStaff('admin')

  const parsed = inviteSchema.safeParse({
    email: String(formData.get('email') ?? '').trim().toLowerCase(),
    role: formData.get('role'),
  })
  if (!parsed.success) {
    const emailIssue = parsed.error.issues.find((issue) => issue.path[0] === 'email')
    return emailIssue
      ? { error: null, emailError: emailIssue.message }
      : { error: 'Elige si entra como administrador o como equipo.' }
  }

  const { data: invitationId, error } = await staff.supabase.rpc('invite_to_company', {
    p_company: staff.companyId,
    p_email: parsed.data.email,
    p_role: parsed.data.role,
  })
  if (error) {
    if (error.code === '22023') return { error: null, emailError: 'Escribe un correo válido.' }
    if (error.code === '23505') {
      return { error: null, emailError: 'Esa persona ya está en el equipo. Cambia sus permisos desde la lista.' }
    }
    return { error: describeTeamError(error, 'No se ha podido crear la invitación.') }
  }

  const result = await emailInvitation(staff, { id: invitationId as string, ...parsed.data })
  revalidatePath(TEAM_PATH)
  return result
}

/** A new link for a pending invitation. The previous one stops working. */
export async function resendInvitation(invitationId: string): Promise<InviteState> {
  const staff = await requireStaff('admin')
  if (!uuid.safeParse(invitationId).success) return { error: 'Esa invitación no existe.' }

  const { data, error } = await staff.supabase
    .from('company_invitations')
    .select('id, email, role')
    .eq('id', invitationId)
    .eq('company_id', staff.companyId)
    .is('accepted_at', null)
    .maybeSingle()
  if (error) return { error: describeTeamError(error, 'No se ha podido leer la invitación.') }
  if (!data) return { error: 'Esa invitación ya no está pendiente.' }

  const result = await emailInvitation(staff, data as { id: string; email: string; role: CompanyRole })
  revalidatePath(TEAM_PATH)
  return result
}

export async function revokeInvitation(invitationId: string): Promise<RowActionResult> {
  const { supabase } = await requireStaff('admin')
  if (!uuid.safeParse(invitationId).success) return { error: 'Esa invitación no existe.' }

  const { error } = await supabase.rpc('revoke_invitation', { p_invitation: invitationId })
  if (error) return { error: describeTeamError(error, 'No se ha podido retirar la invitación.') }

  revalidatePath(TEAM_PATH)
  return { error: null }
}

export async function changeMemberRole(userId: string, role: string): Promise<RowActionResult> {
  const { supabase, companyId } = await requireStaff('admin')
  const parsedRole = assignableRole.safeParse(role)
  if (!uuid.safeParse(userId).success || !parsedRole.success) return { error: 'Ese cambio no es posible.' }

  const { error } = await supabase.rpc('set_member_role', {
    p_company: companyId,
    p_user: userId,
    p_role: parsedRole.data,
  })
  if (error) return { error: describeTeamError(error, 'No se han podido cambiar los permisos.') }

  revalidatePath(TEAM_PATH)
  return { error: null }
}

export async function removeMember(userId: string): Promise<RowActionResult> {
  const { supabase, companyId } = await requireStaff('admin')
  if (!uuid.safeParse(userId).success) return { error: 'Esa persona no está en el equipo.' }

  const { error } = await supabase.rpc('remove_member', { p_company: companyId, p_user: userId })
  if (error) return { error: describeTeamError(error, 'No se ha podido quitar a esta persona.') }

  revalidatePath(TEAM_PATH)
  return { error: null }
}
