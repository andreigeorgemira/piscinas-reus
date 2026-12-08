import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { cache } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createServerSupabaseClient } from '@/lib/supabase/server'
import { hasRole, pickActiveMembership, type CompanyRole, type Membership } from './company-context'
import { listMemberships } from './memberships'

/**
 * The company a person who works in several is looking at. It chooses among
 * the companies the database already lets them into and grants nothing on
 * its own: Row Level Security decides what each request may touch, and a
 * cookie naming a company they do not belong to falls back to their first.
 */
export const ACTIVE_COMPANY_COOKIE = 'active_company'

export type StaffContext = {
  supabase: SupabaseClient
  userId: string
  companyId: string
  role: CompanyRole
  memberships: Membership[]
}

type Resolved =
  | { kind: 'signed-out' }
  | { kind: 'not-staff' }
  | { kind: 'staff'; context: StaffContext }

/**
 * Who is asking and for which company, worked out once per request: the
 * layout, the page and its queries all call requireStaff, and React's cache
 * makes the second call free.
 */
const resolveStaff = cache(async (): Promise<Resolved> => {
  const supabase = await createServerSupabaseClient()

  // getUser revalidates the token against Supabase. getSession only reads the
  // cookie, which a client can forge, so it must not decide anything here.
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { kind: 'signed-out' }

  const memberships = await listMemberships(supabase, user.id)
  const preferred = (await cookies()).get(ACTIVE_COMPANY_COOKIE)?.value
  const active = pickActiveMembership(memberships, preferred)
  if (!active) return { kind: 'not-staff' }

  return {
    kind: 'staff',
    context: { supabase, userId: user.id, companyId: active.companyId, role: active.role, memberships },
  }
})

/**
 * The same answer without the redirects, for the admin layout: it frames
 * every screen and needs the company's name and the person's role, but the
 * route guard and each page's requireStaff are what decide who gets in.
 */
export async function getStaffContext(): Promise<StaffContext | null> {
  const resolved = await resolveStaff()
  return resolved.kind === 'staff' ? resolved.context : null
}

/**
 * Gates a Server Component or Server Action to people who work in a company,
 * and says which company the request is for.
 *
 * Defence in depth, never the boundary: RLS refuses on its own whatever a
 * person may not touch. The route guard in src/lib/supabase/middleware.ts
 * only runs in front of a rendered page, while a Server Action is a POST
 * endpoint reachable without it -- so every action calls this too.
 *
 * `atLeast` is the role the screen or action needs: Ajustes and the team are
 * for admins and owners, the daily work for everyone.
 */
export async function requireStaff(atLeast: CompanyRole = 'staff'): Promise<StaffContext> {
  const resolved = await resolveStaff()

  if (resolved.kind === 'signed-out') redirect('/login?next=%2Fadmin')
  if (resolved.kind === 'not-staff') redirect('/portal')
  if (!hasRole(resolved.context.role, atLeast)) redirect('/admin')

  return resolved.context
}
