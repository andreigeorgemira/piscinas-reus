import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { listPriceBook, UNGROUPED_FILTER, UNGROUPED_NAME } from '@/lib/price-book/queries'
import { adminDb, createUser, defaultCompanyId, makeAdmin, resetDatabase, uniqueEmail } from './helpers/db'
import type { SupabaseClient } from '@supabase/supabase-js'

// Left in module scope, not local to beforeAll, because later tasks in this
// phase append describe blocks to this same file and reuse these fixtures
// rather than paying for a second admin/customer/group setup.
let staff: SupabaseClient
let customer: SupabaseClient
let groupId: string
let bookId: string

beforeAll(async () => {
  await resetDatabase()
  const db = adminDb()

  const boss = await createUser(uniqueEmail('staff'))
  await makeAdmin(boss.id)
  staff = boss.db

  const buyer = await createUser(uniqueEmail('customer'))
  customer = buyer.db

  // Every group and concept belongs to a book (0012_price_books.sql). The
  // seed leaves exactly one behind; these fixtures join it rather than
  // creating a second, so what they assert is what one book holds.
  const { data: book } = await db
    .from('price_books')
    .select('id')
    .order('position')
    .limit(1)
    .single()
  bookId = book!.id

  // Inserted out of position order, so a passing test proves the query
  // sorts rather than merely echoing insertion order.
  const { data: revestimientos } = await db
    .from('price_book_groups')
    .insert({ price_book_id: bookId, name: 'Revestimientos', position: 2 })
    .select()
    .single()

  const { data: albanileria } = await db
    .from('price_book_groups')
    .insert({ price_book_id: bookId, name: 'Albanileria', position: 1 })
    .select()
    .single()
  groupId = albanileria!.id

  // A bulk insert must give every row the same set of keys: PostgREST takes
  // its column list from the batch, and a row that omits one silently gets
  // null (then trips the not-null constraint) instead of the column
  // default. `is_active` is spelled out on every row for that reason.
  await db.from('price_book_items').insert([
    {
      price_book_id: bookId,
      group_id: groupId,
      code: 'ALB-002',
      name: 'Ladrillo',
      unit: 'unit',
      unit_cost: 1.2,
      unit_price: 2.5,
      is_active: true,
    },
    {
      price_book_id: bookId,
      // Retired, but still expected back: this screen exists to bring
      // retired items back, hiding them is the quote editor's job.
      group_id: groupId,
      code: 'ALB-001',
      name: 'Cemento',
      unit: 'kg',
      unit_cost: 0.5,
      unit_price: 1.1,
      is_active: false,
    },
    {
      price_book_id: bookId,
      group_id: revestimientos!.id,
      code: null,
      name: 'Gresite',
      unit: 'm2',
      unit_cost: 4,
      unit_price: 9.9,
      is_active: true,
    },
    {
      price_book_id: bookId,
      group_id: null,
      code: null,
      name: 'Suelto',
      unit: 'unit',
      unit_cost: 3,
      unit_price: 5,
      is_active: true,
    },
  ])
})

afterAll(resetDatabase)

describe('listPriceBook', () => {
  it('orders groups by position with the ungrouped bucket last', async () => {
    const { groups } = await listPriceBook(staff, { priceBookId: bookId })
    expect(groups.map((g) => g.name)).toEqual([
      'Albanileria',
      'Revestimientos',
      UNGROUPED_NAME,
    ])
  })

  it('nests items under their group, ordered by code', async () => {
    const { groups } = await listPriceBook(staff, { priceBookId: bookId })
    const albanileria = groups.find((g) => g.name === 'Albanileria')!
    expect(albanileria.items.map((i) => i.code)).toEqual(['ALB-001', 'ALB-002'])
  })

  it('serialises prices as numbers, not strings', async () => {
    const { groups } = await listPriceBook(staff, { priceBookId: bookId })
    const item = groups.flatMap((g) => g.items)[0]!
    expect(typeof item.unitCost).toBe('number')
    expect(typeof item.unitPrice).toBe('number')
  })

  it('still returns a retired item', async () => {
    const { groups } = await listPriceBook(staff, { priceBookId: bookId })
    const albanileria = groups.find((g) => g.name === 'Albanileria')!
    const retired = albanileria.items.find((i) => i.code === 'ALB-001')
    expect(retired?.isActive).toBe(false)
  })

  it('gives the synthetic ungrouped bucket a null id', async () => {
    const { groups } = await listPriceBook(staff, { priceBookId: bookId })
    const ungrouped = groups.find((g) => g.name === UNGROUPED_NAME)!
    expect(ungrouped.id).toBeNull()
    expect(ungrouped.items.map((i) => i.name)).toEqual(['Suelto'])
  })

  it('returns nothing for a customer, since RLS matches no rows', async () => {
    const { groups } = await listPriceBook(customer, { priceBookId: bookId })
    expect(groups).toEqual([])
  })
})

describe('listPriceBook ungrouped bucket', () => {
  it('is omitted entirely when nothing is ungrouped', async () => {
    // The shared fixture above always has one ungrouped item ('Suelto'), so
    // every assertion so far only ever exercises the guard's true branch -
    // deleting `if (ungroupedItems.length > 0)` in queries.ts would not
    // fail a single test without this one. Reassigning the ungrouped rows
    // into the known fixture group (rather than resetting the database)
    // proves the false branch without disturbing `staff`, `customer` or
    // `groupId`, which later blocks in this file depend on.
    const db = adminDb()
    const { data: ungroupedRows } = await db
      .from('price_book_items')
      .select('id')
      .is('group_id', null)

    await db.from('price_book_items').update({ group_id: groupId }).is('group_id', null)

    try {
      const { groups } = await listPriceBook(staff, { priceBookId: bookId })
      expect(groups.map((g) => g.name)).not.toContain(UNGROUPED_NAME)
    } finally {
      for (const row of ungroupedRows ?? []) {
        await db.from('price_book_items').update({ group_id: null }).eq('id', row.id)
      }
    }
  })
})

describe('listPriceBook paging', () => {
  it('returns one page at a time and counts the whole catalogue', async () => {
    // PostgREST returns at most max_rows rows (1000, supabase/config.toml).
    // The query asks for a page, so the cap is never what decides how much
    // comes back -- but the exact count still has to describe the whole
    // catalogue, because that is what the pager is built from. Drop
    // `count: 'exact'` and this is the test that notices.
    const db = adminDb()
    const marker = 'Cap fixture'
    const bulk = Array.from({ length: 1001 }, (_, index) => ({
      price_book_id: bookId,
      group_id: groupId,
      code: `CAP-${String(index).padStart(4, '0')}`,
      name: `${marker} ${index}`,
      unit: 'unit' as const,
      unit_cost: 1,
      unit_price: 2,
      is_active: true,
    }))

    const { error: insertError } = await db.from('price_book_items').insert(bulk)
    if (insertError) throw insertError

    try {
      const listing = await listPriceBook(staff, { priceBookId: bookId, pageSize: 50 })
      expect(listing.itemsTotal).toBeGreaterThan(1000)
      expect(listing.itemsShown).toBe(50)
      expect(listing.pageCount).toBe(Math.ceil(listing.itemsTotal / 50))

      const second = await listPriceBook(staff, { priceBookId: bookId, pageSize: 50, page: 2 })
      const firstCodes = listing.groups.flatMap((g) => g.items.map((i) => i.code))
      const secondCodes = second.groups.flatMap((g) => g.items.map((i) => i.code))
      expect(secondCodes).toHaveLength(50)
      // Ordered by code and sliced by range, so the two pages share nothing.
      expect(secondCodes.some((code) => firstCodes.includes(code))).toBe(false)
    } finally {
      const { error: cleanupError } = await db
        .from('price_book_items')
        .delete()
        .like('name', `${marker} %`)
      if (cleanupError) throw cleanupError
    }
  })

  it('reports one page for a catalogue that fits on one', async () => {
    const listing = await listPriceBook(staff, { priceBookId: bookId })
    expect(listing.itemsShown).toBe(listing.itemsTotal)
    expect(listing.pageCount).toBe(1)
    expect(listing.page).toBe(1)
  })

  it('lists every group even when the page shows none of its items', async () => {
    const listing = await listPriceBook(staff, { priceBookId: bookId, search: 'no-such-concept-anywhere' })
    expect(listing.itemsTotal).toBe(0)
    expect(listing.allGroups.map((g) => g.name)).toContain('Albanileria')
  })
})

describe('listPriceBook filters', () => {
  it('matches a search against the code', async () => {
    const listing = await listPriceBook(staff, { priceBookId: bookId, search: 'ALB-001' })
    const codes = listing.groups.flatMap((g) => g.items.map((i) => i.code))
    expect(codes).toEqual(['ALB-001'])
  })

  it('matches a search against the name, case-insensitively', async () => {
    const byName = await listPriceBook(staff, { priceBookId: bookId, search: 'suelto' })
    const names = byName.groups.flatMap((g) => g.items.map((i) => i.name))
    expect(names).toContain('Suelto')
  })

  it('survives a search term full of PostgREST filter syntax', async () => {
    // An unquoted value would split this on the comma and send `y)` as a
    // condition of its own, which comes back as a 400 rather than as no
    // results. See quoteFilterValue in src/lib/price-book/queries.ts.
    const listing = await listPriceBook(staff, { priceBookId: bookId, search: 'x,(y)"z' })
    expect(listing.itemsTotal).toBe(0)
  })

  it('narrows to one group', async () => {
    const listing = await listPriceBook(staff, { priceBookId: bookId, groupId })
    const groupsWithItems = listing.groups.filter((g) => g.items.length > 0)
    expect(groupsWithItems.map((g) => g.name)).toEqual(['Albanileria'])
  })

  it('narrows to the items filed under no group', async () => {
    const listing = await listPriceBook(staff, { priceBookId: bookId, groupId: UNGROUPED_FILTER })
    const items = listing.groups.flatMap((g) => g.items)
    expect(items.map((i) => i.name)).toEqual(['Suelto'])
  })
})

describe('price books', () => {
  it('lets two books hold a group with the same name', async () => {
    const db = adminDb()
    const { data: second, error: bookError } = await db
      .from('price_books')
      .insert({ company_id: await defaultCompanyId(), name: `Segundo ${Date.now()}`, position: 50 })
      .select()
      .single()
    if (bookError) throw bookError

    try {
      // 'Albanileria' already exists in the seeded book. Uniqueness moved
      // inside the book in 0012_price_books.sql, so this is not a clash.
      const { error } = await db
        .from('price_book_groups')
        .insert({ price_book_id: second!.id, name: 'Albanileria', position: 1 })
      expect(error).toBeNull()
    } finally {
      await db.from('price_books').delete().eq('id', second!.id)
    }
  })

  it('lets two books hold a concept with the same code', async () => {
    const db = adminDb()
    const { data: second } = await db
      .from('price_books')
      .insert({ company_id: await defaultCompanyId(), name: `Códigos ${Date.now()}`, position: 51 })
      .select()
      .single()

    try {
      const { error } = await db.from('price_book_items').insert({
        price_book_id: second!.id,
        code: 'ALB-002',
        name: 'Ladrillo de otro tarifario',
        unit: 'unit',
        unit_cost: 1,
        unit_price: 2,
        is_active: true,
      })
      expect(error).toBeNull()
    } finally {
      await db.from('price_books').delete().eq('id', second!.id)
    }
  })

  it('refuses a concept filed under a group from another book', async () => {
    const db = adminDb()
    const { data: second } = await db
      .from('price_books')
      .insert({ company_id: await defaultCompanyId(), name: `Cruzado ${Date.now()}`, position: 52 })
      .select()
      .single()

    try {
      // The composite foreign key is the whole point: without it this rule
      // would live in the application and hold only until the first direct
      // API call ignored it.
      const { error } = await db.from('price_book_items').insert({
        price_book_id: second!.id,
        group_id: groupId,
        code: `CROSS-${Date.now()}`,
        name: 'Concepto cruzado',
        unit: 'unit',
        unit_cost: 1,
        unit_price: 2,
        is_active: true,
      })
      expect(error?.code).toBe('23503')
    } finally {
      await db.from('price_books').delete().eq('id', second!.id)
    }
  })

  it('takes its groups and concepts with it when deleted', async () => {
    const db = adminDb()
    const { data: doomed } = await db
      .from('price_books')
      .insert({ company_id: await defaultCompanyId(), name: `Efímero ${Date.now()}`, position: 53 })
      .select()
      .single()

    const { data: group } = await db
      .from('price_book_groups')
      .insert({ price_book_id: doomed!.id, name: 'Grupo efímero', position: 1 })
      .select()
      .single()

    const { data: item } = await db
      .from('price_book_items')
      .insert({
        price_book_id: doomed!.id,
        group_id: group!.id,
        code: `EPH-${Date.now()}`,
        name: 'Concepto efímero',
        unit: 'unit',
        unit_cost: 1,
        unit_price: 2,
        is_active: true,
      })
      .select()
      .single()

    await db.from('price_books').delete().eq('id', doomed!.id)

    const { data: groupAfter } = await db
      .from('price_book_groups')
      .select('id')
      .eq('id', group!.id)
    const { data: itemAfter } = await db.from('price_book_items').select('id').eq('id', item!.id)
    expect(groupAfter).toEqual([])
    expect(itemAfter).toEqual([])
  })

  it('hides every book from a customer', async () => {
    const { data } = await customer.from('price_books').select('id')
    expect(data).toEqual([])
  })
})

// Server Actions need a request context (cookies()) that vitest cannot
// provide, so this block does not call src/app/admin/price-book/actions.ts
// directly. Instead it runs the same statements those actions issue,
// through the same authenticated clients, and pins the schema/RLS behaviour
// those actions are built on: unique-name and unique-code violations
// surfacing as 23505 for describeWriteError to translate, a deleted group
// leaving its items in place, and a customer's writes being refused or
// matching nothing. It may well pass on the first run -- that is the point
// of a characterisation test, not a sign the schema is untested.
describe('price book group and item writes', () => {
  it('lets staff create a group', async () => {
    const { error } = await staff
      .from('price_book_groups')
      .insert({ price_book_id: bookId, name: 'Vasos', position: 5 })
    expect(error).toBeNull()
  })

  it('rejects a duplicate group name with 23505', async () => {
    // 'Albanileria' already exists from the module-scope fixture.
    const { error } = await staff
      .from('price_book_groups')
      .insert({ price_book_id: bookId, name: 'Albanileria', position: 9 })
    expect(error?.code).toBe('23505')
  })

  it('rejects a duplicate item code with 23505', async () => {
    // 'ALB-002' already belongs to the fixture's 'Ladrillo' item.
    const { error } = await staff.from('price_book_items').insert({
      price_book_id: bookId,
      group_id: groupId,
      code: 'ALB-002',
      name: 'Duplicado',
      unit: 'unit',
      unit_cost: 1,
      unit_price: 1,
      is_active: true,
    })
    expect(error?.code).toBe('23505')
  })

  it('lets two items share a null code', async () => {
    const { error } = await staff.from('price_book_items').insert([
      {
        price_book_id: bookId,
        group_id: groupId,
        code: null,
        name: 'Sin código A',
        unit: 'unit',
        unit_cost: 1,
        unit_price: 1,
        is_active: true,
      },
      {
        price_book_id: bookId,
        group_id: groupId,
        code: null,
        name: 'Sin código B',
        unit: 'unit',
        unit_cost: 1,
        unit_price: 1,
        is_active: true,
      },
    ])
    expect(error).toBeNull()
  })

  it("moves a deleted group's items to the ungrouped bucket instead of deleting them", async () => {
    const db = adminDb()
    const { data: group } = await db
      .from('price_book_groups')
      .insert({ price_book_id: bookId, name: 'Temporal', position: 50 })
      .select()
      .single()
    const { data: item } = await db
      .from('price_book_items')
      .insert({
        price_book_id: bookId,
        group_id: group!.id,
        code: 'TMP-001',
        name: 'Item temporal',
        unit: 'unit',
        unit_cost: 1,
        unit_price: 1,
        is_active: true,
      })
      .select()
      .single()

    const { error } = await staff.from('price_book_groups').delete().eq('id', group!.id)
    expect(error).toBeNull()

    const { data: survivor } = await db
      .from('price_book_items')
      .select('group_id')
      .eq('id', item!.id)
      .single()
    expect(survivor?.group_id).toBeNull()
  })

  it('refuses a customer insert into price_book_groups', async () => {
    const { error } = await customer
      .from('price_book_groups')
      .insert({ name: 'Intruso', position: 1 })
    expect(error?.code).toBe('42501')
  })

  it('leaves a group untouched when a customer updates or deletes it, since RLS matches no row', async () => {
    const db = adminDb()
    const before = await db.from('price_book_groups').select('name').eq('id', groupId).single()

    // Neither call errors: RLS filters `groupId` out of the customer's view
    // before the write ever runs, so both statements affect zero rows rather
    // than being refused the way the insert above is.
    const update = await customer
      .from('price_book_groups')
      .update({ name: 'Hackeado' })
      .eq('id', groupId)
    expect(update.error).toBeNull()

    const del = await customer.from('price_book_groups').delete().eq('id', groupId)
    expect(del.error).toBeNull()

    const after = await db.from('price_book_groups').select('name').eq('id', groupId).single()
    expect(after.data?.name).toBe(before.data?.name)
  })
})

// Deleting a catalogue item is the irreversible sibling of retiring it
// (setItemActive). This proves the reason it is still safe to offer once an
// item has been copied onto a quote: quote_items.price_book_item_id is
// `on delete set null` (0001_core_schema.sql), so the line loses only the
// pointer back to the catalogue and keeps every field a client has already
// seen. The fixture sends the quote only after its line exists, because
// 0009_quote_immutability.sql freezes quote_items the moment a quote leaves
// 'draft'.
describe('deleting a price book item', () => {
  it("unlinks a sent quote's line but leaves its copied name and price untouched", async () => {
    const db = adminDb()

    const { data: client, error: clientError } = await db
      .from('clients')
      .insert({ company_id: await defaultCompanyId(), email: uniqueEmail('provenance'), full_name: 'Cliente Provenance' })
      .select()
      .single()
    if (clientError) throw clientError

    const { data: item, error: itemError } = await db
      .from('price_book_items')
      .insert({
        price_book_id: bookId,
        code: 'PROV-001',
        name: 'Bomba de calor',
        unit: 'unit',
        unit_cost: 500,
        unit_price: 900,
        is_active: true,
      })
      .select()
      .single()
    if (itemError) throw itemError

    const { data: quote, error: quoteError } = await db
      .from('quotes')
      .insert({
        company_id: await defaultCompanyId(),
        client_id: client!.id,
        reference: 'Q-2026-9001',
        title: 'Provenance',
        access_token: 'token-provenance',
      })
      .select()
      .single()
    if (quoteError) throw quoteError

    const { data: line, error: lineError } = await db
      .from('quote_items')
      .insert({
        quote_id: quote!.id,
        price_book_item_id: item!.id,
        name: item!.name,
        unit: item!.unit,
        unit_price: item!.unit_price,
      })
      .select()
      .single()
    if (lineError) throw lineError

    const { error: sendError } = await db
      .from('quotes')
      .update({ status: 'sent' })
      .eq('id', quote!.id)
    if (sendError) throw sendError

    const { error: deleteError } = await staff.from('price_book_items').delete().eq('id', item!.id)
    expect(deleteError).toBeNull()

    const { data: survivor, error: survivorError } = await db
      .from('quote_items')
      .select('name, unit_price, price_book_item_id')
      .eq('id', line!.id)
      .single()
    if (survivorError) throw survivorError
    expect(survivor.name).toBe('Bomba de calor')
    expect(survivor.unit_price).toBe(900)
    expect(survivor.price_book_item_id).toBeNull()
  })

  // The carve-out in 0011_quote_item_unlink.sql only tolerates
  // price_book_item_id turning null with nothing else on the row changing --
  // this is the negative half proving that boundary is real. Without the
  // jsonb-diff clause, an UPDATE that nulls price_book_item_id would pass
  // the guard regardless of what else rides along in the same statement,
  // exactly the price-smuggling hole immutability.test.ts's 'refuses a price
  // change smuggled in together with a client_selected toggle on a sent
  // quote' case already closes for the client_selected carve-out.
  it('refuses a price change smuggled in together with the price_book_item_id unlink on a sent quote', async () => {
    const db = adminDb()

    const { data: client, error: clientError } = await db
      .from('clients')
      .insert({ company_id: await defaultCompanyId(), email: uniqueEmail('provenance-smuggle'), full_name: 'Cliente Provenance Smuggle' })
      .select()
      .single()
    if (clientError) throw clientError

    const { data: item, error: itemError } = await db
      .from('price_book_items')
      .insert({
        price_book_id: bookId,
        code: 'PROV-002',
        name: 'Filtro de arena',
        unit: 'unit',
        unit_cost: 200,
        unit_price: 350,
        is_active: true,
      })
      .select()
      .single()
    if (itemError) throw itemError

    const { data: quote, error: quoteError } = await db
      .from('quotes')
      .insert({
        company_id: await defaultCompanyId(),
        client_id: client!.id,
        reference: 'Q-2026-9002',
        title: 'Provenance smuggle',
        access_token: 'token-provenance-smuggle',
      })
      .select()
      .single()
    if (quoteError) throw quoteError

    const { data: line, error: lineError } = await db
      .from('quote_items')
      .insert({
        quote_id: quote!.id,
        price_book_item_id: item!.id,
        name: item!.name,
        unit: item!.unit,
        unit_price: item!.unit_price,
      })
      .select()
      .single()
    if (lineError) throw lineError

    const { error: sendError } = await db
      .from('quotes')
      .update({ status: 'sent' })
      .eq('id', quote!.id)
    if (sendError) throw sendError

    const { error: smuggleError } = await staff
      .from('quote_items')
      .update({ price_book_item_id: null, unit_price: 1 })
      .eq('id', line!.id)
    expect(smuggleError).not.toBeNull()
    expect(smuggleError!.code).toBe('P0001')

    const { data: unchanged, error: unchangedError } = await db
      .from('quote_items')
      .select('unit_price, price_book_item_id')
      .eq('id', line!.id)
      .single()
    if (unchangedError) throw unchangedError
    expect(unchanged!.unit_price).toBe(350)
    expect(unchanged!.price_book_item_id).toBe(item!.id)
  })
})
