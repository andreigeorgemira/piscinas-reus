import type { SupabaseClient } from '@supabase/supabase-js'
import { COMPANY_ROLES, type CompanyRole } from '@/lib/auth/company-context'

/**
 * The people of a company and the invitations still waiting, as the Equipo
 * screen shows them. Both reads are the database's to allow: company_team
 * answers members of the company only, and company_invitations is visible to
 * its admins and owner only (0022_team.sql).
 */

export type TeamMember = {
  userId: string
  fullName: string | null
  email: string
  role: CompanyRole
  joinedAt: string
}

export type PendingInvitation = {
  id: string
  email: string
  role: CompanyRole
  createdAt: string
  expiresAt: string
}

function asRole(value: unknown): CompanyRole | null {
  return (COMPANY_ROLES as readonly unknown[]).includes(value) ? (value as CompanyRole) : null
}

export async function listTeam(supabase: SupabaseClient, companyId: string): Promise<TeamMember[]> {
  const { data, error } = await supabase.rpc('company_team', { p_company: companyId })
  if (error) throw new Error(`Could not read the team: ${error.message}`)

  return ((data ?? []) as Record<string, unknown>[]).flatMap((row) => {
    const role = asRole(row.role)
    if (!role || typeof row.user_id !== 'string' || typeof row.email !== 'string') return []
    return [
      {
        userId: row.user_id,
        fullName: typeof row.full_name === 'string' && row.full_name.trim() ? row.full_name : null,
        email: row.email,
        role,
        joinedAt: String(row.joined_at),
      },
    ]
  })
}

export async function listPendingInvitations(
  supabase: SupabaseClient,
  companyId: string,
): Promise<PendingInvitation[]> {
  const { data, error } = await supabase
    .from('company_invitations')
    .select('id, email, role, created_at, expires_at')
    .eq('company_id', companyId)
    .is('accepted_at', null)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })
  if (error) throw new Error(`Could not read the invitations: ${error.message}`)

  return (data ?? []).flatMap((row) => {
    const role = asRole(row.role)
    if (!role) return []
    return [{ id: row.id, email: row.email, role, createdAt: row.created_at, expiresAt: row.expires_at }]
  })
}

/** The trade name of each company, for the switcher. Missing names are left out. */
export async function listCompanyNames(
  supabase: SupabaseClient,
  companyIds: readonly string[],
): Promise<Map<string, string>> {
  if (companyIds.length === 0) return new Map()
  const { data, error } = await supabase
    .from('company_settings')
    .select('company_id, trade_name')
    .in('company_id', [...companyIds])
  if (error) {
    console.error('listCompanyNames failed', { code: error.code })
    return new Map()
  }
  return new Map((data ?? []).map((row) => [row.company_id as string, row.trade_name as string]))
}
