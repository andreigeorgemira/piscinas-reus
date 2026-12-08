'use server'

import { GONE_MESSAGE } from '@/app/admin/action-state'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import type { PostgrestError } from '@supabase/supabase-js'
import type { ActionState } from '@/app/admin/action-state'
import { readUuid } from '@/app/admin/form-values'
import { requireStaff } from '@/lib/auth/require-staff'
import { buildQuoteEmail } from '@/lib/email/quote-email'
import { sendEmail } from '@/lib/email/send'
import { publicQuoteUrl } from '@/lib/quotes/public'
import {
  fieldIssues,
  firstIssue,
  isPastDate,
  quoteInputFromForm,
  quoteInputSchema,
  quoteInputToRow,
  todayInSpain,
} from '@/lib/quotes/schema'
import { getCompanySettings } from '@/lib/settings/queries'
import { isEditable, QUOTE_STATUSES, type QuoteStatus } from '@/lib/quotes/status'

export type { ActionState }

const INVALID_ID = 'El presupuesto no es válido.'

const PAST_VALIDITY = 'La validez ya ha pasado. Pon una fecha a partir de hoy, o déjala en blanco.'

/**
 * A database refusal, in words a staff member can act on.
 *
 * P0001 is this schema's own voice: both guard_quote_item_edit
 * (0009_quote_immutability.sql) and set_quote_status
 * (0013_quote_lifecycle.sql) raise it, and its message is written for a
 * developer reading a log. The screen says what to do about it instead, and
 * the original goes to the log where that wording belongs.
 */
function describeWriteError(error: PostgrestError, fallback: string): string {
  switch (error.code) {
    case 'P0001':
      console.error('quote write refused by the database', error)
      return fallback
    case '23503':
      return 'El cliente ya no existe.'
    case '22008':
    case '22007':
      return 'Alguna fecha no es válida.'
    case '42501':
      return 'No tienes permiso para hacer esto.'
    default:
      console.error('quote write failed', error)
      return 'No se pudo guardar el cambio. Inténtalo de nuevo.'
  }
}

/**
 * Opens a quote and goes to it.
 *
 * The reference and the access token are not passed: the database allocates
 * both (0013_quote_lifecycle.sql). Neither is the status -- a new quote is a
 * draft by the column's own default, and there is no screen from which
 * creating something already sent would make sense.
 *
 * It redirects instead of returning, because there is nothing to say: the
 * quote that was just created is the next screen. redirect() throws the
 * NEXT_REDIRECT control flow error, so nothing after it runs
 * (node_modules/next/dist/docs/01-app/01-getting-started/07-mutating-data.md).
 */
export async function createQuote(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const { supabase, companyId } = await requireStaff()

  const parsed = quoteInputSchema.safeParse(quoteInputFromForm(formData))
  if (!parsed.success) {
    // Field by field, so the dialog can mark the box that is wrong instead of
    // printing one sentence over six inputs and clearing them all.
    return { error: firstIssue(parsed.error), fields: fieldIssues(parsed.error) }
  }
  if (isPastDate(parsed.data.validUntil, todayInSpain())) {
    return { error: PAST_VALIDITY, fields: { validUntil: PAST_VALIDITY } }
  }

  // A form with no VAT box at all (a POST from anywhere but the dialog) gets
  // the company's default, the same rate the dialog would have offered.
  const row = quoteInputToRow(parsed.data)
  if (!formData.has('vat_rate')) {
    row.vat_rate = (await getCompanySettings(supabase, companyId)).defaultVatRate
  }

  // The quote belongs to the company being worked in. A client of another
  // company is refused by the composite foreign key (0020) and reads as
  // "El cliente ya no existe", which, from here, is what it is.
  const { data, error } = await supabase
    .from('quotes')
    .insert({ ...row, company_id: companyId })
    .select('id')
    .single()

  if (error) {
    return { error: describeWriteError(error, 'No se pudo crear el presupuesto.') }
  }

  revalidatePath('/admin/quotes')
  if (parsed.data.clientId) {
    revalidatePath(`/admin/clients/${parsed.data.clientId}`)
  }
  redirect(`/admin/quotes/${data!.id}`)
}

/**
 * The quote's own fields: client, title, dates, notes. Not its lines.
 *
 * Refused unless the quote is a draft, and the check is here rather than in the
 * database -- which is worth being explicit about, because it is the one rule on
 * this screen that is NOT enforced by Postgres. The lines of a sent quote are
 * frozen by a trigger (0009_quote_immutability.sql); its title, its client and
 * the notes the PDF prints are not, so a POST straight at this endpoint could
 * change what a client is reading while they read it. The panel hides the Editar
 * button in the same case, but a hidden button is not a rule.
 *
 * A trigger on public.quotes is the better home for this, and it is a narrow
 * one to write: it has to let set_quote_status through, since that function
 * updates status, sent_at, responded_at and access_token on a quote that is by
 * definition not a draft. Left for the migration that can be tested on its own
 * rather than bundled into this screen.
 */
export async function updateQuote(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const { supabase, companyId } = await requireStaff()

  const id = readUuid(formData, 'id')
  if (id === null) {
    return { error: INVALID_ID }
  }

  const parsed = quoteInputSchema.safeParse(quoteInputFromForm(formData))
  if (!parsed.success) {
    return { error: firstIssue(parsed.error), fields: fieldIssues(parsed.error) }
  }
  if (isPastDate(parsed.data.validUntil, todayInSpain())) {
    return { error: PAST_VALIDITY, fields: { validUntil: PAST_VALIDITY } }
  }

  const { data: current, error: readError } = await supabase
    .from('quotes')
    .select('status')
    .eq('id', id)
    .eq('company_id', companyId)
    .maybeSingle()

  if (readError) {
    return { error: describeWriteError(readError, 'No se pudo leer el presupuesto.') }
  }
  // Not found and not visible are the same answer on purpose: RLS is what
  // hides another caller's quote, and saying which it was would say whether
  // the id exists.
  if (!current) {
    return { error: INVALID_ID }
  }
  if (!isEditable(current.status as QuoteStatus)) {
    return {
      error:
        'Este presupuesto ya no es un borrador. Vuelve a borrador antes de cambiar sus datos.',
    }
  }

  const { data: changed, error } = await supabase
    .from('quotes')
    .update(quoteInputToRow(parsed.data))
    .eq('id', id)
    .eq('company_id', companyId)
    .select('id')

  if (error) {
    return { error: describeWriteError(error, 'No se pudo guardar el presupuesto.') }
  }
  if (changed.length === 0) return { error: GONE_MESSAGE }

  revalidatePath('/admin/quotes')
  revalidatePath(`/admin/quotes/${id}`)
  return { error: null }
}

/**
 * Moves a quote between statuses.
 *
 * Every side effect belongs to set_quote_status in the database: stamping
 * sent_at, creating the project on acceptance, rotating the access token on the
 * way back to draft. This function only says which move was asked for.
 */
export async function moveQuoteStatus(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const { supabase } = await requireStaff()

  const id = readUuid(formData, 'id')
  if (id === null) {
    return { error: INVALID_ID }
  }

  const status = formData.get('status')
  if (typeof status !== 'string' || !(QUOTE_STATUSES as readonly string[]).includes(status)) {
    return { error: 'Ese estado no existe.' }
  }

  const { error } = await supabase.rpc('set_quote_status', {
    p_quote_id: id,
    p_status: status as QuoteStatus,
  })

  if (error) {
    // The one P0001 from set_quote_status worth its own sentence: accepting is
    // where a quote becomes a project, and a project belongs to somebody
    // (0014_quote_without_client.sql).
    if (error.message.includes('has no client')) {
      return {
        error:
          'Asigna un cliente antes de aceptarlo: al aceptar nace el proyecto, y un proyecto es de alguien.',
      }
    }
    return {
      error: describeWriteError(error, 'Ese cambio de estado no es posible desde el estado actual.'),
    }
  }

  revalidatePath('/admin/quotes')
  revalidatePath(`/admin/quotes/${id}`)
  return { error: null }
}

/**
 * What sending answers with.
 *
 * `skipped` is the honest case: no RESEND_API_KEY on this deployment, so the
 * quote was marked as sent and the link is live, but nothing left the building.
 * The screen says exactly that rather than claiming an email.
 */
export type SendQuoteState = ActionState & { skipped?: boolean }

/**
 * Sends the quote to its client and, with it, moves the quote to 'sent'.
 *
 * The move comes FIRST, and that order is the whole design. A draft has no
 * public page -- quote_by_token refuses one (0015_public_quote_link.sql) -- so
 * an email sent before the move would carry a link that 404s for as long as the
 * two steps are apart. And the move cannot be undone afterwards to "clean up" a
 * failed send: returning to draft rotates the token (0013), which would kill the
 * link in the message that did go out.
 *
 * So: mark it sent, then send, and if the sending fails say so plainly -- the
 * quote is sent, the link works, try the email again or paste the link into one
 * of your own.
 *
 * This is also the answer to sending twice: re-sending an already sent quote
 * changes no status and mints no new token, so both messages point at the same
 * document.
 */
export async function sendQuoteToClient(
  _previous: SendQuoteState,
  formData: FormData,
): Promise<SendQuoteState> {
  const { supabase, companyId } = await requireStaff()

  const id = readUuid(formData, 'id')
  if (id === null) {
    return { error: INVALID_ID }
  }

  const { data, error: readError } = await supabase
    .from('quotes')
    .select(
      'company_id, reference, title, status, valid_until, access_token, client_id, clients(full_name, email)',
    )
    .eq('id', id)
    .eq('company_id', companyId)
    .maybeSingle()

  if (readError) {
    return { error: describeWriteError(readError, 'No se pudo leer el presupuesto.') }
  }
  if (!data) {
    return { error: INVALID_ID }
  }

  const quote = data as unknown as {
    company_id: string
    reference: string
    title: string
    status: QuoteStatus
    valid_until: string | null
    access_token: string
    client_id: string | null
    clients: { full_name: string; email: string } | null
  }

  /*
   * The total comes from its own read, not from an embedded select: quote_totals
   * is a VIEW, and PostgREST can only embed what it can see a foreign key for
   * (the same reason readTotals exists in src/lib/quotes/queries.ts). Asking for
   * it as an embed answers PGRST200 and no total at all.
   */
  const [{ data: totals, error: totalsError }, company] = await Promise.all([
    supabase
      .from('quote_totals')
      .select('grand_total, vat_rate, total_with_vat')
      .eq('quote_id', id)
      .maybeSingle(),
    // The email is signed by the company the quote belongs to.
    getCompanySettings(supabase, quote.company_id),
  ])
  // An email with a total of zero is worse than no email: say so instead.
  if (totalsError || !totals) {
    console.error('could not read the quote total for the email', totalsError)
    return { error: 'No se pudo leer el total del presupuesto. Inténtalo de nuevo.' }
  }
  const vatRate = totals.vat_rate === null ? null : Number(totals.vat_rate)

  if (!quote.clients?.email) {
    return {
      error:
        'Asigna un cliente con correo antes de enviarlo. Puedes crearlo desde el propio presupuesto.',
    }
  }

  if (quote.status === 'accepted' || quote.status === 'rejected') {
    return { error: 'Este presupuesto ya tiene respuesta del cliente.' }
  }

  if (quote.status === 'draft') {
    const { error } = await supabase.rpc('set_quote_status', {
      p_quote_id: id,
      p_status: 'sent',
    })
    if (error) {
      return { error: describeWriteError(error, 'No se pudo marcar como enviado.') }
    }
  }

  const rawMessage = formData.get('message')
  const email = buildQuoteEmail({
    reference: quote.reference,
    title: quote.title,
    clientName: quote.clients.full_name,
    total: vatRate === null ? Number(totals.grand_total) : Number(totals.total_with_vat),
    vatRate,
    company,
    validUntil: quote.valid_until,
    url: publicQuoteUrl(quote.access_token),
    message: typeof rawMessage === 'string' ? rawMessage.slice(0, 2000) : null,
  })

  const sent = await sendEmail({
    to: quote.clients.email,
    subject: email.subject,
    html: email.html,
    text: email.text,
  })

  revalidatePath('/admin/quotes')
  revalidatePath(`/admin/quotes/${id}`)

  if (!sent.ok) {
    return {
      error: `${sent.error} El presupuesto queda marcado como enviado y el enlace ya funciona: puedes copiarlo y mandarlo tú.`,
    }
  }

  return { error: null, skipped: sent.skipped }
}

/** What duplicating a quote answers with: the copy's own reference, to name it. */
export type DuplicateQuoteState = ActionState & { reference?: string }

/**
 * Copies a quote and every line on it.
 *
 * The most common thing a pool builder quotes is the quote they wrote last week
 * with two numbers changed, and until now that meant ticking forty concepts
 * again. The copy is a draft whatever the original was, with its own reference
 * and its own access token (both allocated by the database), so nothing about
 * the original moves and no link is shared between them.
 *
 * Lines are copied field by field rather than with `select *`: the copy must not
 * inherit `client_selected` (the client's answer about THIS document) and must
 * not carry the original's id. Everything else is the snapshot the line already
 * was.
 */
export async function duplicateQuote(
  _previous: DuplicateQuoteState,
  formData: FormData,
): Promise<DuplicateQuoteState> {
  const { supabase, companyId } = await requireStaff()

  const id = readUuid(formData, 'id')
  if (id === null) {
    return { error: INVALID_ID }
  }

  const { data: original, error: readError } = await supabase
    .from('quotes')
    .select(
      'company_id, client_id, title, start_date_planned, valid_until, client_notes, internal_notes, vat_rate, quote_items(price_book_item_id, group_name, name, description, unit, quantity, unit_cost, unit_price, discount_pct, is_recommended, position), quote_groups(name, position, display)',
    )
    .eq('id', id)
    .eq('company_id', companyId)
    .maybeSingle()

  if (readError) {
    return { error: describeWriteError(readError, 'No se pudo leer el presupuesto.') }
  }
  if (!original) {
    return { error: INVALID_ID }
  }

  const source = original as unknown as {
    company_id: string
    client_id: string | null
    title: string
    start_date_planned: string | null
    valid_until: string | null
    client_notes: string | null
    internal_notes: string | null
    vat_rate: number | null
    quote_items: Record<string, unknown>[]
    quote_groups: { name: string; position: number; display: string }[]
  }

  const { data: copy, error } = await supabase
    .from('quotes')
    .insert({
      // The copy stays in the company of the original, with the same client.
      company_id: source.company_id,
      client_id: source.client_id,
      // Named so the two are never confused in a list sorted by date. 200 is the
      // column's limit, so a long title loses its tail rather than the suffix.
      title: `${source.title} (copia)`.slice(0, 200),
      start_date_planned: source.start_date_planned,
      valid_until: source.valid_until,
      client_notes: source.client_notes,
      internal_notes: source.internal_notes,
      vat_rate: source.vat_rate,
    })
    .select('id, reference')
    .single()

  if (error) {
    return { error: describeWriteError(error, 'No se pudo duplicar el presupuesto.') }
  }

  if (source.quote_items.length > 0) {
    const { error: linesError } = await supabase
      .from('quote_items')
      .insert(source.quote_items.map((line) => ({ ...line, quote_id: copy!.id })))

    if (linesError) {
      // The copy exists but is empty, and saying so is better than a silent
      // half-copy: the quote is there to open, delete or fill by hand.
      console.error('could not copy the quote lines', linesError)
      revalidatePath('/admin/quotes')
      return {
        error: `Se creó ${copy!.reference} pero sus líneas no se copiaron. Ábrelo y revísalo.`,
      }
    }
  }

  // How the original was presented comes with it: the copy is the same
  // document, and the groups staff hid prices on stay hidden.
  if (source.quote_groups.length > 0) {
    const { error: groupsError } = await supabase
      .from('quote_groups')
      .insert(source.quote_groups.map((group) => ({ ...group, quote_id: copy!.id })))
    if (groupsError) {
      console.error('could not copy the quote presentation', groupsError)
      revalidatePath('/admin/quotes')
      return {
        error: `Se creó ${copy!.reference} con sus líneas, pero no con la presentación de sus grupos. Revísala antes de enviarlo.`,
      }
    }
  }

  revalidatePath('/admin/quotes')
  if (source.client_id) {
    revalidatePath(`/admin/clients/${source.client_id}`)
  }
  return { error: null, reference: copy!.reference }
}

/**
 * Deletes a quote and every line on it: `quote_items.quote_id` cascades
 * (0001_core_schema.sql).
 *
 * Legal even once sent, and deliberately so -- the guard in 0009 lets the
 * cascade through because destroying the record is honest where silently
 * editing a figure a client is reading is not. What it does not do is retire
 * the access token: the link simply stops resolving, and the token is freed for
 * a later quote to be given. That is worth knowing but not worth preventing --
 * an old link resolving to a different quote's numbers would need the token to
 * be reused, and new_access_token() draws from 244 random bits.
 */
export async function deleteQuote(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const { supabase, companyId } = await requireStaff()

  const id = readUuid(formData, 'id')
  if (id === null) {
    return { error: INVALID_ID }
  }

  const { data: changed, error } = await supabase
    .from('quotes')
    .delete()
    .eq('id', id)
    .eq('company_id', companyId)
    .select('id')
  if (error) {
    return { error: describeWriteError(error, 'No se pudo borrar el presupuesto.') }
  }
  if (changed.length === 0) return { error: GONE_MESSAGE }

  revalidatePath('/admin/quotes')
  redirect('/admin/quotes')
}
