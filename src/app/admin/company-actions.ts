'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { rememberActiveCompany } from '@/lib/auth/active-company'
import { requireStaff } from '@/lib/auth/require-staff'

/**
 * Moves the panel to another company the person works in. The choice is
 * checked against their memberships before it is remembered, and lands on
 * the dashboard: whatever screen they were on belongs to the company they
 * are leaving.
 */
export async function switchCompany(formData: FormData): Promise<void> {
  const { memberships } = await requireStaff()
  const target = formData.get('companyId')

  if (typeof target === 'string' && memberships.some((membership) => membership.companyId === target)) {
    await rememberActiveCompany(target)
    revalidatePath('/admin', 'layout')
  }
  redirect('/admin')
}
