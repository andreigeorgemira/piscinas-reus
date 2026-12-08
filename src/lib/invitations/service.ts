import { isInvitationToken, parseInvitationPreview } from '@/lib/invitations/preview'
import { createAdminSupabaseClient } from '@/lib/supabase/admin'

/**
 * The two steps of an invitation that no signed-in person may take for
 * themselves, done with the service role. This is the only module under src/
 * that uses it (see eslint.config.mjs), and each function here takes nothing
 * a caller could aim elsewhere: an invitation id the caller was just given by
 * invite_to_company, or a token that came out of an inbox.
 *
 * Why they exist at all is at the top of supabase/migrations/0022_team.sql:
 * whoever holds a link token can make the account of the invited address, so
 * the token must reach that mailbox and nobody else -- not the admin who
 * invited, who only ever sees the invitation's id.
 */

/**
 * A fresh link token for an open invitation, to be emailed and then
 * forgotten. Any earlier link for it stops working. `limit` when the company
 * has used up its invitation emails for the day (0022_team.sql).
 */
export type IssuedToken = { ok: true; token: string } | { ok: false; reason: 'limit' | 'failed' }

export async function issueInvitationToken(invitationId: string): Promise<IssuedToken> {
  const { data, error } = await createAdminSupabaseClient().rpc('invitation_token', { p_invitation: invitationId })
  if (error) {
    if (error.code === '54000') return { ok: false, reason: 'limit' }
    console.error('issueInvitationToken failed', { code: error.code, message: error.message })
    return { ok: false, reason: 'failed' }
  }
  return typeof data === 'string' ? { ok: true, token: data } : { ok: false, reason: 'failed' }
}

export type CreateAccountResult =
  | { ok: true; email: string }
  | { ok: false; reason: 'invalid' | 'exists' | 'failed' }

/**
 * Makes the account an invitation is addressed to, already confirmed: the
 * token arrived in that mailbox, which is the proof a confirmation email
 * would ask for. The address comes from the invitation, never from the form,
 * so a token cannot make an account for any other.
 *
 * Public sign-up is closed (supabase/config.toml), so this is the one way an
 * account comes into being from the product.
 */
export async function createInvitedAccount(input: {
  token: string
  fullName: string
  password: string
}): Promise<CreateAccountResult> {
  if (!isInvitationToken(input.token)) return { ok: false, reason: 'invalid' }

  const admin = createAdminSupabaseClient()
  const preview = await admin.rpc('invitation_preview', { p_token: input.token })
  const invitation = preview.error ? null : parseInvitationPreview(preview.data)
  if (!invitation) return { ok: false, reason: 'invalid' }

  const { error } = await admin.auth.admin.createUser({
    email: invitation.email,
    password: input.password,
    email_confirm: true,
    user_metadata: { full_name: input.fullName },
  })
  if (error) {
    if (error.code === 'email_exists' || /already (been )?registered/i.test(error.message)) {
      return { ok: false, reason: 'exists' }
    }
    console.error('createInvitedAccount failed', { code: error.code, status: error.status })
    return { ok: false, reason: 'failed' }
  }
  return { ok: true, email: invitation.email }
}
