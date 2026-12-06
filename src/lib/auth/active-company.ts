import { cookies } from 'next/headers'
import { ACTIVE_COMPANY_COOKIE } from '@/lib/auth/require-staff'

/** A year: the choice is a preference, and the next sign-in should keep it. */
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365

/**
 * Remembers which company the person is working in. Only a Server Action or
 * Route Handler may call this (Next sets cookies nowhere else), and only with
 * a company the caller has just checked they belong to: requireStaff reads the
 * cookie back against the memberships anyway, so a stale or forged value
 * falls back to the default and grants nothing.
 */
export async function rememberActiveCompany(companyId: string): Promise<void> {
  ;(await cookies()).set(ACTIVE_COMPANY_COOKIE, companyId, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: ONE_YEAR_SECONDS,
  })
}
