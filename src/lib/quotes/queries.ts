import type { SupabaseClient } from '@supabase/supabase-js'
import type { UnitType } from '@/lib/price-book/schema'
import { escapeFilterTerm } from '@/lib/supabase/filters'
import { roundMoney } from '@/lib/money'
import { documentSections, presentationOrder, UNGROUPED_LABEL, type GroupDisplay, type GroupSetting } from './presentation'
import { lineTotal } from './totals'
import type { QuoteStatus } from './status'

/** How many quotes one screen holds. */
export const DEFAULT_PAGE_SIZE = 25

/**
 * How many clients a search resolves before it gives up widening.
 *
 * Searching quotes by a client's surname is done by resolving the name to ids
 * and adding them to the filter (see listQuotes), and those ids travel in the
 * query string. A surname shared by three hundred clients would build a URL
 * long enough for PostgREST to refuse with a 414 -- the same wall the price
 * book's code lookup hit. Past the cap the answer is a narrower search, which
 * is what the client screen is for.
 */
const CLIENT_MATCH_LIMIT = 50

/** Every total the admin screens show. Cost and margin are admin-only. */
export type QuoteTotals = {
  baseTotal: number
  recommendedTotal: number
  selectedExtrasTotal: number
  grandTotal: number
  costTotal: number
  margin: number
  /** The quote's own VAT rate (0019). Null: the document carries no VAT. */
  vatRate: number | null
  vatTotal: number
  totalWithVat: number
}

/** A quote as a list row shows it. */
export type QuoteListRow = {
  id: string
  reference: string
  title: string
  status: QuoteStatus
  clientId: string | null
  clientName: string | null
  /** Where sending would send it. Null when the quote has no client yet. */
  clientEmail: string | null
  createdAt: string
  sentAt: string | null
  validUntil: string | null
  projectReference: string | null
  /**
   * The credential in the public link. Admin-only data, on an admin-only screen:
   * the row offers "copiar enlace" and the PDF without a second read.
   */
  accessToken: string
  /** How many lines the quote holds. A quote with none is a quote nobody wrote. */
  lineCount: number
  totals: QuoteTotals
}

export type QuoteListing = {
  quotes: QuoteListRow[]
  shown: number
  total: number
  page: number
  pageSize: number
  pageCount: number
}

export type QuoteFilter = {
  /** Free text matched against the reference, the title and the client's name. */
  search?: string | null
  /** One status, or null for every one of them. */
  status?: QuoteStatus | null
  /** Only this client's quotes. What the client's own page shows. */
  clientId?: string | null
  page?: number
  pageSize?: number
}

/** A line of a quote. Every field is the snapshot the line was written with. */
export type QuoteItem = {
  id: string
  /** Where the line came from, when it came from the catalogue. Provenance only. */
  priceBookItemId: string | null
  /**
   * The code of that concept today, for a line shown outside its own book --
   * a line from another price book is still a catalogue line, not a free one.
   * Null for a free line, or when the concept has since been deleted.
   */
  priceBookCode: string | null
  groupName: string | null
  name: string
  description: string | null
  unit: UnitType
  quantity: number
  unitCost: number
  unitPrice: number
  discountPct: number
  isRecommended: boolean
  clientSelected: boolean
  position: number
  /** When the line was written. The board orders copies and free lines by it. */
  createdAt: string
}

/** A quote, everything on its screen, in one object. */
export type QuoteDetail = {
  id: string
  reference: string
  title: string
  status: QuoteStatus
  startDatePlanned: string | null
  validUntil: string | null
  clientNotes: string | null
  internalNotes: string | null
  accessToken: string
  sentAt: string | null
  respondedAt: string | null
  /** What the client left behind when they answered from the public link. */
  signedName: string | null
  signedAt: string | null
  rejectionReason: string | null
  /** VAT charged on this quote (0019). Null: no VAT on the document. */
  vatRate: number | null
  /** How each group is presented to the client (public.quote_groups). */
  groups: GroupSetting[]
  createdAt: string
  /**
   * Null until somebody puts a name on the quote: a price is often quoted
   * before the client exists as a record (0014_quote_without_client.sql).
   */
  client: {
    id: string
    fullName: string
    email: string
    phone: string | null
    address: string | null
    city: string | null
    postalCode: string | null
  } | null
  project: { id: string; reference: string } | null
  items: QuoteItem[]
  totals: QuoteTotals
}

const ZERO_TOTALS: QuoteTotals = {
  baseTotal: 0,
  recommendedTotal: 0,
  selectedExtrasTotal: 0,
  grandTotal: 0,
  costTotal: 0,
  margin: 0,
  vatRate: null,
  vatTotal: 0,
  totalWithVat: 0,
}

type TotalsRow = {
  quote_id: string
  base_total: number
  recommended_total: number
  selected_extras_total: number
  grand_total: number
  cost_total: number
  margin: number
  vat_rate: number | null
  vat_total: number
  total_with_vat: number
}

function toTotals(row: TotalsRow | undefined): QuoteTotals {
  if (!row) return ZERO_TOTALS
  return {
    baseTotal: row.base_total,
    recommendedTotal: row.recommended_total,
    selectedExtrasTotal: row.selected_extras_total,
    grandTotal: row.grand_total,
    costTotal: row.cost_total,
    margin: row.margin,
    vatRate: row.vat_rate === null ? null : Number(row.vat_rate),
    vatTotal: row.vat_total,
    totalWithVat: row.total_with_vat,
  }
}

type ItemRow = {
  id: string
  price_book_item_id: string | null
  group_name: string | null
  name: string
  description: string | null
  unit: UnitType
  quantity: number
  unit_cost: number
  unit_price: number
  discount_pct: number
  is_recommended: boolean
  client_selected: boolean
  position: number
  created_at: string
  /** The concept the line came from, embedded through price_book_item_id. */
  price_book_items: { code: string | null } | null
}

function toItem(row: ItemRow): QuoteItem {
  return {
    id: row.id,
    priceBookItemId: row.price_book_item_id,
    priceBookCode: row.price_book_items?.code ?? null,
    groupName: row.group_name,
    name: row.name,
    description: row.description,
    unit: row.unit,
    quantity: row.quantity,
    unitCost: row.unit_cost,
    unitPrice: row.unit_price,
    discountPct: row.discount_pct,
    isRecommended: row.is_recommended,
    clientSelected: row.client_selected,
    position: row.position,
    createdAt: row.created_at,
  }
}

const ITEM_SELECT =
  'id, price_book_item_id, group_name, name, description, unit, quantity, unit_cost, unit_price, discount_pct, is_recommended, client_selected, position, created_at, price_book_items(code)'

/**
 * Reads the totals of a set of quotes.
 *
 * Its own query rather than an embedded select: `quote_totals` is a view, and
 * PostgREST can only embed what it can see a foreign key for. The view
 * exposes quote_id and nothing declares it a reference to quotes.id, so the
 * rows are fetched by id and joined here.
 *
 * A quote with no lines has no row in the view at all (the view groups over a
 * left join, so it does have one -- with zeros), but a quote the caller cannot
 * read has none either, which is why a missing row reads as zeros rather than
 * as an error: an admin always gets the row, and nobody else gets the quote.
 */
async function readTotals(
  supabase: SupabaseClient,
  quoteIds: string[],
): Promise<Map<string, QuoteTotals>> {
  if (quoteIds.length === 0) return new Map()

  const { data, error } = await supabase
    .from('quote_totals')
    .select(
      'quote_id, base_total, recommended_total, selected_extras_total, grand_total, cost_total, margin, vat_rate, vat_total, total_with_vat',
    )
    .in('quote_id', quoteIds)

  if (error) throw error

  return new Map((data as TotalsRow[]).map((row) => [row.quote_id, toTotals(row)]))
}

type QuoteListRowResponse = {
  id: string
  reference: string
  title: string
  status: QuoteStatus
  client_id: string | null
  created_at: string
  sent_at: string | null
  valid_until: string | null
  access_token: string
  clients: { full_name: string; email: string } | null
  projects: { reference: string } | null
  /** An embedded aggregate, which PostgREST answers as a one-element array. */
  quote_items: { count: number }[]
}

/**
 * One page of the quote list, newest first.
 *
 * The client's name and the project's reference come along as embedded
 * selects, because a list of quotes that says only 'Q-2026-0004' is a list of
 * filing codes: the first thing anyone asks of a quote is whose it is.
 *
 * `clients` is embedded as a nullable object although `quotes.client_id` is
 * `not null`: the row is only absent when RLS hides the client from the
 * caller, which for an admin never happens. Reading it as nullable costs one
 * fallback and turns a would-be crash into a row that renders.
 */
export async function listQuotes(
  supabase: SupabaseClient,
  companyId: string,
  filter: QuoteFilter = {},
): Promise<QuoteListing> {
  const pageSize = Math.max(1, Math.trunc(filter.pageSize ?? DEFAULT_PAGE_SIZE))
  const page = Math.max(1, Math.trunc(filter.page ?? 1))
  const from = (page - 1) * pageSize

  let query = supabase
    .from('quotes')
    .select(
      'id, reference, title, status, client_id, created_at, sent_at, valid_until, access_token, clients(full_name, email), projects(reference), quote_items(count)',
      { count: 'exact' },
    )
    // RLS lets a person read every company they work in; the list is the
    // one they are working in now.
    .eq('company_id', companyId)

  if (filter.status) {
    query = query.eq('status', filter.status)
  }

  if (filter.clientId) {
    query = query.eq('client_id', filter.clientId)
  }

  const search = filter.search?.trim() ?? ''
  if (search !== '') {
    const term = escapeFilterTerm(search)
    const conditions = [`reference.ilike."*${term}*"`, `title.ilike."*${term}*"`]

    // Staff type a surname into this box, not a reference. A filter on an
    // embedded resource would only trim the embedded rows, not the quotes, so
    // the name is resolved to client ids first and those join the same `or`.
    // One extra round trip, and only while searching.
    const { data: matches, error } = await supabase
      .from('clients')
      .select('id')
      .eq('company_id', companyId)
      .or(`full_name.ilike."*${term}*",email.ilike."*${term}*"`)
      .limit(CLIENT_MATCH_LIMIT)

    if (error) throw error

    const ids = (matches as { id: string }[]).map((row) => row.id)
    if (ids.length > 0) {
      conditions.push(`client_id.in.(${ids.join(',')})`)
    }

    query = query.or(conditions.join(','))
  }

  const { data, error, count } = await query
    .order('created_at', { ascending: false })
    .range(from, from + pageSize - 1)

  if (error) throw error

  /*
   * The cast goes through `unknown` because this project has no generated
   * database types: supabase-js cannot know the cardinality of an embedded
   * resource, so it infers an array, while PostgREST answers a to-one embed
   * (a quote's client, a concept's group) with an object -- which is what the
   * integration suite observes, e.g. the `projects` assertion in
   * tests/integration/quote-lifecycle.test.ts. An aggregate embed like
   * `price_book_items(count)` really is a one-element array, and those stay
   * typed as one above.
   */
  const rows = data as unknown as QuoteListRowResponse[]
  const totals = await readTotals(
    supabase,
    rows.map((row) => row.id),
  )

  const quotes: QuoteListRow[] = rows.map((row) => ({
    id: row.id,
    reference: row.reference,
    title: row.title,
    status: row.status,
    clientId: row.client_id,
    clientName: row.clients?.full_name ?? null,
    clientEmail: row.clients?.email ?? null,
    createdAt: row.created_at,
    sentAt: row.sent_at,
    validUntil: row.valid_until,
    projectReference: row.projects?.reference ?? null,
    accessToken: row.access_token,
    lineCount: row.quote_items[0]?.count ?? 0,
    totals: totals.get(row.id) ?? ZERO_TOTALS,
  }))

  const total = count ?? quotes.length

  return {
    quotes,
    shown: quotes.length,
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  }
}

/**
 * Every line of one quote, in no particular order.
 *
 * The board decides the order (src/lib/quotes/board.ts), so this deliberately
 * does not: a read that imposed `position` would make the next position depend
 * on the last one.
 */
export async function listQuoteItems(
  supabase: SupabaseClient,
  quoteId: string,
): Promise<QuoteItem[]> {
  const { data, error } = await supabase
    .from('quote_items')
    .select(ITEM_SELECT)
    .eq('quote_id', quoteId)

  if (error) throw error

  return (data as unknown as ItemRow[]).map(toItem)
}

type QuoteDetailResponse = {
  id: string
  reference: string
  title: string
  status: QuoteStatus
  start_date_planned: string | null
  valid_until: string | null
  client_notes: string | null
  internal_notes: string | null
  access_token: string
  sent_at: string | null
  responded_at: string | null
  signed_name: string | null
  signed_at: string | null
  rejection_reason: string | null
  vat_rate: number | null
  created_at: string
  clients: {
    id: string
    full_name: string
    email: string
    phone: string | null
    address: string | null
    city: string | null
    postal_code: string | null
  } | null
  projects: { id: string; reference: string } | null
  quote_items: ItemRow[]
  quote_groups: { name: string; position: number; display: GroupDisplay }[]
}

/**
 * One quote of the company being worked in, with everything its editor
 * renders, or null when it does not exist, RLS hides it, or it belongs to
 * another company the person also works in -- the screen around it (clients,
 * price books, VAT default) is that company's, and mixing the two would offer
 * choices the database then refuses.
 *
 * Lines are ordered by `position`, then by creation: position is what dragging
 * a row writes, and two lines added in the same second before anything was
 * dragged would otherwise swap places between renders.
 */
export async function getQuote(
  supabase: SupabaseClient,
  companyId: string,
  id: string,
): Promise<QuoteDetail | null> {
  const [quoteResult, totals] = await Promise.all([
    supabase
      .from('quotes')
      .select(
        `id, reference, title, status, start_date_planned, valid_until, client_notes, internal_notes,
         access_token, sent_at, responded_at, signed_name, signed_at, rejection_reason, vat_rate, created_at,
         clients(id, full_name, email, phone, address, city, postal_code),
         projects(id, reference),
         quote_items(${ITEM_SELECT}),
         quote_groups(name, position, display)`,
      )
      .eq('id', id)
      .eq('company_id', companyId)
      .order('position', { referencedTable: 'quote_items' })
      .order('created_at', { referencedTable: 'quote_items' })
      .maybeSingle(),
    readTotals(supabase, [id]),
  ])

  if (quoteResult.error) throw quoteResult.error
  if (!quoteResult.data) return null

  // An embedded to-one resource, typed as explained in listQuotes above.
  const row = quoteResult.data as unknown as QuoteDetailResponse

  return {
    id: row.id,
    reference: row.reference,
    title: row.title,
    status: row.status,
    startDatePlanned: row.start_date_planned,
    validUntil: row.valid_until,
    clientNotes: row.client_notes,
    internalNotes: row.internal_notes,
    accessToken: row.access_token,
    sentAt: row.sent_at,
    respondedAt: row.responded_at,
    signedName: row.signed_name,
    signedAt: row.signed_at,
    rejectionReason: row.rejection_reason,
    vatRate: row.vat_rate === null ? null : Number(row.vat_rate),
    groups: row.quote_groups
      .map((group) => ({ name: group.name, position: group.position, display: group.display }))
      .sort((a, b) => a.position - b.position),
    createdAt: row.created_at,
    client: row.clients
      ? {
          id: row.clients.id,
          fullName: row.clients.full_name,
          email: row.clients.email,
          phone: row.clients.phone,
          address: row.clients.address,
          city: row.clients.city,
          postalCode: row.clients.postal_code,
        }
      : null,
    project: row.projects ? { id: row.projects.id, reference: row.projects.reference } : null,
    items: row.quote_items.map(toItem),
    totals: totals.get(id) ?? ZERO_TOTALS,
  }
}

/** What a quote card draws as its little document: the groups and their subtotals. */
export type QuoteCardSummary = {
  groups: { name: string; subtotal: number; lineCount: number }[]
  extrasCount: number
}

/**
 * The contents of a page of quotes, summarised for their cards: each quote's
 * groups in the order its document prints them, with their subtotals.
 *
 * Two reads for the whole page (lines and group settings), not one per card.
 * Staff-only like everything here: RLS answers nothing to anybody else.
 */
export async function listQuoteCardSummaries(
  supabase: SupabaseClient,
  quoteIds: string[],
): Promise<Record<string, QuoteCardSummary>> {
  if (quoteIds.length === 0) return {}

  const [lines, settings] = await Promise.all([
    supabase
      .from('quote_items')
      .select('quote_id, group_name, quantity, unit_price, discount_pct, is_recommended, position, created_at')
      .in('quote_id', quoteIds),
    supabase.from('quote_groups').select('quote_id, name, position, display').in('quote_id', quoteIds),
  ])
  if (lines.error) throw lines.error
  if (settings.error) throw settings.error

  type Line = {
    quote_id: string
    group_name: string | null
    quantity: number
    unit_price: number
    discount_pct: number
    is_recommended: boolean
    position: number
    created_at: string
  }

  const summaries: Record<string, QuoteCardSummary> = {}
  for (const id of quoteIds) {
    const own = (lines.data as Line[])
      .filter((line) => line.quote_id === id)
      .sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at))
      .map((line) => ({
        groupName: line.group_name,
        isRecommended: line.is_recommended,
        total: lineTotal({ quantity: Number(line.quantity), unitPrice: Number(line.unit_price), discountPct: Number(line.discount_pct) }),
      }))
    const groupSettings = (settings.data as (GroupSetting & { quote_id: string })[]).filter(
      (setting) => setting.quote_id === id,
    )

    summaries[id] = {
      groups: documentSections(presentationOrder(own, groupSettings), groupSettings).map((section) => ({
        name: section.groupName ?? UNGROUPED_LABEL,
        subtotal: roundMoney(section.lines.reduce((sum, line) => sum + line.total, 0)),
        lineCount: section.lines.length,
      })),
      extrasCount: own.filter((line) => line.isRecommended).length,
    }
  }
  return summaries
}
