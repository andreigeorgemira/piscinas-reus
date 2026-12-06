/**
 * Which company a staff member is working in, decided without a database:
 * the pure half of src/lib/auth/require-staff.ts, kept apart so it can be
 * tested on its own.
 */

export const COMPANY_ROLES = ['owner', 'admin', 'staff'] as const
export type CompanyRole = (typeof COMPANY_ROLES)[number]

export type Membership = { companyId: string; role: CompanyRole }

/** How each role is named on screen and in email. */
export const ROLE_LABELS: Record<CompanyRole, string> = {
  owner: 'Propietario',
  admin: 'Administrador',
  staff: 'Equipo',
}

/** What each role may do includes everything the roles below it may. */
const RANK: Record<CompanyRole, number> = { staff: 1, admin: 2, owner: 3 }

export function hasRole(role: CompanyRole, atLeast: CompanyRole): boolean {
  return RANK[role] >= RANK[atLeast]
}

function isCompanyRole(value: unknown): value is CompanyRole {
  return typeof value === 'string' && (COMPANY_ROLES as readonly string[]).includes(value)
}

/**
 * company_members rows, as PostgREST returns them, into memberships. A role
 * this code does not know is dropped rather than read as some default: a
 * person is never given more than the database said.
 */
export function parseMemberships(rows: readonly { company_id: unknown; role: unknown }[] | null): Membership[] {
  return (rows ?? []).flatMap((row) =>
    typeof row.company_id === 'string' && isCompanyRole(row.role)
      ? [{ companyId: row.company_id, role: row.role }]
      : [],
  )
}

/**
 * The company the cookie names, if the person works there; otherwise the
 * first they joined. The cookie only chooses among companies the database
 * already lets them into -- a forged one falls back to the default and
 * grants nothing.
 */
export function pickActiveMembership(
  memberships: readonly Membership[],
  preferred: string | undefined,
): Membership | null {
  return memberships.find((m) => m.companyId === preferred) ?? memberships[0] ?? null
}
