'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { rememberActiveCompany } from '@/lib/auth/active-company'
import { isInvitationToken } from '@/lib/invitations/preview'
import { createInvitedAccount } from '@/lib/invitations/service'
import { createServerSupabaseClient } from '@/lib/supabase/server'
import type { JoinState } from './state'

/**
 * Taking up an invitation. accept_invitation (0022_team.sql) decides whether
 * the signed-in person is the one invited; this only says the outcome in
 * words and opens the company's panel.
 */

const accountSchema = z.object({
  fullName: z.string().trim().min(1, 'Escribe tu nombre.').max(120, 'El nombre es demasiado largo.'),
  // 72 is where bcrypt stops reading; a longer password would only seem stronger.
  password: z
    .string()
    .min(8, 'La contraseña necesita al menos 8 caracteres.')
    .max(72, 'La contraseña no puede pasar de 72 caracteres.'),
})

async function joinAndOpen(token: string): Promise<JoinState> {
  const supabase = await createServerSupabaseClient()
  const { data: companyId, error } = await supabase.rpc('accept_invitation', { p_token: token })
  if (error) {
    if (error.code === 'P0002') return { error: 'La invitación ya no es válida: ha caducado, se ha usado o se ha retirado.' }
    if (error.code === '42501') return { error: 'Esta invitación es para otra dirección de correo.' }
    console.error('accept_invitation failed', { code: error.code })
    return { error: 'No se ha podido aceptar la invitación. Inténtalo de nuevo.' }
  }

  await rememberActiveCompany(companyId as string)
  revalidatePath('/', 'layout')
  redirect('/admin')
}

export async function acceptInvitation(token: string): Promise<JoinState> {
  if (!isInvitationToken(token)) return { error: 'La invitación no es válida.' }
  return joinAndOpen(token)
}

export async function createAccountAndJoin(token: string, _previous: JoinState, formData: FormData): Promise<JoinState> {
  if (!isInvitationToken(token)) return { error: 'La invitación no es válida.' }

  const parsed = accountSchema.safeParse({ fullName: formData.get('fullName'), password: formData.get('password') })
  if (!parsed.success) {
    const fields: JoinState['fields'] = {}
    for (const issue of parsed.error.issues) {
      const key = issue.path[0]
      if ((key === 'fullName' || key === 'password') && !fields[key]) fields[key] = issue.message
    }
    return { error: null, fields }
  }

  const created = await createInvitedAccount({ token, ...parsed.data })
  if (!created.ok) {
    if (created.reason === 'exists') {
      return { error: 'Ya hay una cuenta con este correo. Entra con tu contraseña y acepta desde aquí.' }
    }
    if (created.reason === 'invalid') {
      return { error: 'La invitación ya no es válida: ha caducado, se ha usado o se ha retirado.' }
    }
    return { error: 'No se ha podido crear la cuenta. Inténtalo de nuevo.' }
  }

  const supabase = await createServerSupabaseClient()
  const { error } = await supabase.auth.signInWithPassword({ email: created.email, password: parsed.data.password })
  if (error) {
    console.error('sign-in after invited account failed', { code: error.code })
    return { error: 'La cuenta está creada, pero no se ha podido entrar. Entra desde el acceso y vuelve a este enlace.' }
  }
  return joinAndOpen(token)
}

/** Signs out the wrong account and comes back to the same invitation. */
export async function signOutForInvitation(token: string): Promise<void> {
  const supabase = await createServerSupabaseClient()
  await supabase.auth.signOut()
  revalidatePath('/', 'layout')
  redirect(isInvitationToken(token) ? `/invite/${token}` : '/login')
}
