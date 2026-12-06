import type { Metadata } from 'next'
import Link from 'next/link'
import { PageHeader } from '@/app/admin/page-header'
import { HEADER_BUTTON_CLASS } from '@/app/admin/price-book/ui'
import { requireStaff } from '@/lib/auth/require-staff'
import { getCompanySettings } from '@/lib/settings/queries'
import { SettingsForm } from './settings-form'

export const metadata: Metadata = { title: 'Ajustes' }

/** The company's details, its VAT default and the footer of every quote. */
export default async function SettingsPage() {
  const { supabase, companyId } = await requireStaff('admin')
  const settings = await getCompanySettings(supabase, companyId)

  return (
    <>
      <PageHeader title="Ajustes" meta="Empresa, datos fiscales e IVA">
        {/* The bottom bar on a phone has no room for Equipo; this is its door there. */}
        <Link href="/admin/team" className={`${HEADER_BUTTON_CLASS} md:hidden`}>
          Equipo
        </Link>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <SettingsForm settings={settings} />
      </div>
    </>
  )
}
