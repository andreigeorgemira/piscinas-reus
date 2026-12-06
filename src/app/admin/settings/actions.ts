'use server'

import { revalidatePath } from 'next/cache'
import type { ActionState } from '@/app/admin/action-state'
import { requireStaff } from '@/lib/auth/require-staff'
import {
  companySettingsFromForm,
  companySettingsSchema,
  companySettingsToRow,
  fieldIssues,
  firstIssue,
} from '@/lib/settings/schema'

export type { ActionState }

/**
 * Saves the company settings: the letterhead every quote prints and the VAT a
 * new quote starts with.
 *
 * What it never does is touch a quote. Each quote keeps the VAT rate it was
 * written with (0019), and the letterhead is read when a document is drawn, so
 * a quote sent last month prints the company's details as they are today but
 * charges the VAT it was sent with.
 */
export async function updateCompanySettings(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  // Ajustes are for admins and owners; staff do the daily work.
  const { supabase, companyId } = await requireStaff('admin')

  const parsed = companySettingsSchema.safeParse(companySettingsFromForm(formData))
  if (!parsed.success) {
    return { error: firstIssue(parsed.error), fields: fieldIssues(parsed.error) }
  }

  const { data, error } = await supabase
    .from('company_settings')
    .update(companySettingsToRow(parsed.data))
    .eq('company_id', companyId)
    .select('company_id')

  // An update RLS filters out is not an error, just zero rows: read it as the
  // refusal it is rather than telling the person their changes were saved.
  if (!error && (data ?? []).length === 0) {
    return { error: 'No tienes permiso para cambiar los ajustes.' }
  }

  if (error) {
    console.error('company settings write failed', error)
    return {
      error:
        error.code === '42501'
          ? 'No tienes permiso para cambiar los ajustes.'
          : 'No se pudieron guardar los ajustes. Inténtalo de nuevo.',
    }
  }

  // The whole panel: the sidebar shows the trade name, the quote screens offer
  // the VAT default and print the letterhead.
  revalidatePath('/admin', 'layout')
  return { error: null }
}
