import type { SupabaseClient } from '@supabase/supabase-js'
import { parseMemberships, type Membership } from './company-context'

/**
 * Every company this user works in, oldest membership first.
 *
 * A failed lookup is logged and read as "none": an unanswered question is
 * not a yes, so the caller sends the visitor away rather than failing open.
 * The log is what tells the team why an owner suddenly lands on /portal.
 */
export async function listMemberships(supabase: SupabaseClient, userId: string): Promise<Membership[]> {
  const { data, error } = await supabase
    .from('company_members')
    .select('company_id, role')
    .eq('user_id', userId)
    .order('created_at')
  if (error) {
    console.error('company membership lookup failed', error)
    return []
  }
  return parseMemberships(data)
}
