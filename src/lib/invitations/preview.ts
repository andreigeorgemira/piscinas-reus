import { COMPANY_ROLES, type CompanyRole } from '@/lib/auth/company-context'

/** A token that can be in a link: 32 random bytes in hex (0022_team.sql). */
export const INVITATION_TOKEN_PATTERN = /^[0-9a-f]{64}$/

export function isInvitationToken(value: unknown): value is string {
  return typeof value === 'string' && INVITATION_TOKEN_PATTERN.test(value)
}

/** What invitation_preview says about an open invitation. */
export type InvitationPreview = { companyName: string; role: CompanyRole; email: string }

/** invitation_preview's answer, or null for anything that is not an open invitation. */
export function parseInvitationPreview(value: unknown): InvitationPreview | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  if (typeof row.company_name !== 'string' || typeof row.email !== 'string') return null
  if (!(COMPANY_ROLES as readonly unknown[]).includes(row.role)) return null
  return { companyName: row.company_name, role: row.role as CompanyRole, email: row.email }
}

/** Whether the signed-in address is the invited one. Addresses compare without case, as citext does. */
export function isSameAddress(a: string | null | undefined, b: string): boolean {
  return typeof a === 'string' && a.trim().toLowerCase() === b.trim().toLowerCase()
}
