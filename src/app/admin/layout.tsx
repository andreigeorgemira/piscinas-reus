import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { AdminProviders } from '@/components/ui/providers'
import { hasRole } from '@/lib/auth/company-context'
import { getStaffContext } from '@/lib/auth/require-staff'
import { MobileNav, MobileTopBar } from './mobile-nav'
import { Sidebar } from './sidebar'
import { SIDEBAR_COOKIE } from './sidebar-cookie'
import type { AdminUser } from './user-menu'
import { readTradeName } from '@/lib/settings/brand'
import { listCompanyNames } from '@/lib/team/queries'

/**
 * The frame every admin screen renders inside: a sidebar on the left, the
 * page's own header and content on the right.
 *
 * The page sits in a panel inset into the shell; the brand row and the page
 * header are sized so their baselines line up across the seam.
 *
 * This does not gate anything. The route guard in
 * src/lib/supabase/middleware.ts and requireStaff in each page are the two
 * places that decide who gets in; a layout that redirected as well would
 * simply be a third copy of the same rule to keep in sync.
 */
export default async function AdminLayout({ children }: LayoutProps<'/admin'>) {
  const staff = await getStaffContext()
  if (!staff) {
    // The route guard has already sent outsiders away; reaching this means
    // the membership read failed between the two, and the page's own
    // requireStaff will redirect. Render nothing rather than a frame with no
    // company in it.
    return null
  }
  const { supabase, companyId, role, memberships } = staff
  const {
    data: { user },
  } = await supabase.auth.getUser()

  // The profile carries the name the sidebar shows. A missing
  // row is not an error worth a broken screen: the menu falls back to the
  // address, which is always there.
  const { data: profile } = user
    ? await supabase.from('profiles').select('full_name, phone').eq('id', user.id).single()
    : { data: null }

  // Names for the switcher, read only when there is something to switch to.
  const names =
    memberships.length > 1
      ? await listCompanyNames(
          supabase,
          memberships.map((membership) => membership.companyId),
        )
      : new Map<string, string>()

  const adminUser: AdminUser = {
    email: user?.email ?? '',
    fullName: profile?.full_name ?? '',
    phone: profile?.phone ?? '',
    role,
    companies: memberships
      .map((membership) => ({
        id: membership.companyId,
        name: names.get(membership.companyId) ?? 'Empresa sin nombre',
        active: membership.companyId === companyId,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es')),
  }
  // Equipo and Ajustes are for admins and owners.
  const canManage = hasRole(role, 'admin')

  const collapsed = (await cookies()).get(SIDEBAR_COOKIE)?.value === 'collapsed'
  const tradeName = (await readTradeName(supabase, companyId)) ?? 'Mi empresa'

  return (
    <AdminProviders>
      <div className="flex h-dvh overflow-hidden bg-shell text-ink">
        <Sidebar defaultCollapsed={collapsed} user={adminUser} tradeName={tradeName} canManage={canManage} />
        {/*
          The page is a panel set into the shell: inset 8px, a hairline and a
          card shadow, so the sidebar reads as the desk and the page as the
          sheet on it. pb-14 on phones: the bottom navigation must not cover
          the last row.
        */}
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-canvas pb-14 md:my-2 md:mr-2 md:rounded-xl md:border md:border-shell-line md:pb-0 md:shadow-card">
          <MobileTopBar tradeName={tradeName} user={adminUser} />
          {children}
        </main>
        <MobileNav canManage={canManage} />
      </div>
    </AdminProviders>
  )
}

/**
 * Every admin tab says whose panel it is, with the company's own name: "Tarifas
 * · Reformas Ruiz" rather than the name of whoever installed the app.
 */
export async function generateMetadata(): Promise<Metadata> {
  const staff = await getStaffContext()
  const tradeName = (staff && (await readTradeName(staff.supabase, staff.companyId))) ?? 'Panel'
  return { title: { default: tradeName, template: `%s · ${tradeName}` } }
}
