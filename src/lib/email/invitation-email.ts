import { ROLE_LABELS, type CompanyRole } from '@/lib/auth/company-context'
import { escapeHtml } from '@/lib/email/escape-html'

/**
 * The email that invites someone into a company's team.
 *
 * Pure, like the quote email, and plain for the same reason: it is a message
 * from people the reader works with, not a campaign. It says who invites, to
 * what, and that the link is personal and short-lived, so a reader who did not
 * expect it knows they can ignore it.
 */
export type InvitationEmailInput = {
  companyName: string
  /** The admin who invited, when their profile has a name. */
  inviterName: string | null
  role: CompanyRole
  /** /invite/<token>, absolute. */
  url: string
  productName: string
}

export type InvitationEmail = { subject: string; html: string; text: string }

/** How long a link lasts: 0022_team.sql, company_invitations.expires_at. */
const EXPIRES_IN_DAYS = 14

export function buildInvitationEmail(input: InvitationEmailInput): InvitationEmail {
  const inviter = input.inviterName?.trim() || null
  const subject = inviter ? `${inviter} te invita a ${input.companyName}` : `Invitación a ${input.companyName}`
  const opening = `${inviter ?? input.companyName} te ha invitado a trabajar en ${input.companyName} como ${ROLE_LABELS[input.role]}. Presupuestos, clientes y tarifas se llevan en ${input.productName}.`
  const action = 'Acepta la invitación desde este enlace. Si aún no tienes cuenta, la crearás en el mismo paso.'
  const fineprint = `Caduca en ${EXPIRES_IN_DAYS} días y solo sirve para esta dirección de correo. Si no esperabas esta invitación, ignora este mensaje.`

  const text = ['Hola,', '', opening, '', action, input.url, '', fineprint].join('\n')

  const html = `<!doctype html>
<html lang="es">
<body style="margin:0;padding:24px;background:#f6f7f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#16181d;">
  <table role="presentation" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e3e6ea;border-radius:12px;">
    <tr><td style="padding:24px 24px 8px;">
      <p style="margin:0;font-size:15px;font-weight:600;">${escapeHtml(input.companyName)}</p>
    </td></tr>
    <tr><td style="padding:8px 24px 0;">
      <p style="margin:16px 0 0;font-size:14px;">Hola,</p>
      <p style="margin:8px 0 0;font-size:14px;line-height:22px;">${escapeHtml(opening)}</p>
      <p style="margin:16px 0 0;font-size:14px;line-height:22px;">${escapeHtml(action)}</p>
    </td></tr>
    <tr><td style="padding:20px 24px 24px;">
      <a href="${escapeHtml(input.url)}" style="display:inline-block;background:#16181d;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 20px;border-radius:8px;">Aceptar la invitación</a>
      <p style="margin:12px 0 0;font-size:11px;color:#9aa1ab;word-break:break-all;">${escapeHtml(input.url)}</p>
      <p style="margin:12px 0 0;font-size:12px;line-height:18px;color:#6b7280;">${escapeHtml(fineprint)}</p>
    </td></tr>
  </table>
</body>
</html>`

  return { subject, html, text }
}
