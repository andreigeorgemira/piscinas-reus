import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  addMember,
  adminDb,
  anonDb,
  createCompany,
  createUser,
  resetDatabase,
  uniqueEmail,
} from './helpers/db'

/**
 * What 0021_tenant_rls.sql promises: a company's people reach that company's
 * rows and nothing of any other, whatever they ask for and however they ask.
 *
 * Two companies, each with an owner and a member of staff, and one person who
 * is a client of both. Every fixture is written through the session of the
 * company that owns it, so the policies are exercised on the way in as well
 * as on the way out; the service role only reads back what really happened.
 */
type Person = { id: string; db: SupabaseClient }

const admin = adminDb()
let companyA: string
let companyB: string
let ownerA: Person
let staffA: Person
let ownerB: Person
let shared: Person
const sharedEmail = uniqueEmail('cliente-de-ambas')

/** What each company made, by its own hand. */
const made = {
  A: { client: '', quote: '', book: '', bookItem: '' },
  B: { client: '', quote: '', book: '', bookItem: '' },
}

async function seed(company: string, owner: Person, key: 'A' | 'B') {
  const db = owner.db
  const client = await db
    .from('clients')
    .insert({ company_id: company, email: sharedEmail, full_name: 'Jordi Pons' })
    .select('id')
    .single()
  if (client.error) throw client.error

  const quote = await db
    .from('quotes')
    .insert({ company_id: company, client_id: client.data.id, title: `Reforma ${key}` })
    .select('id')
    .single()
  if (quote.error) throw quote.error

  const line = await db
    .from('quote_items')
    .insert({ quote_id: quote.data.id, name: 'Mano de obra', unit_price: 40, group_name: 'Obra' })
  if (line.error) throw line.error
  const group = await db.from('quote_groups').insert({ quote_id: quote.data.id, name: 'Obra' })
  if (group.error) throw group.error

  const sent = await db.rpc('set_quote_status', { p_quote_id: quote.data.id, p_status: 'sent' })
  if (sent.error) throw sent.error

  const book = await db
    .from('price_books')
    .insert({ company_id: company, name: `Tarifa ${key}` })
    .select('id')
    .single()
  if (book.error) throw book.error
  const bookGroup = await db.from('price_book_groups').insert({ price_book_id: book.data.id, name: 'Oficios' })
  if (bookGroup.error) throw bookGroup.error
  const bookItem = await db
    .from('price_book_items')
    .insert({ price_book_id: book.data.id, name: 'Hora de oficial', unit_price: 35 })
    .select('id')
    .single()
  if (bookItem.error) throw bookItem.error

  made[key] = {
    client: client.data.id,
    quote: quote.data.id,
    book: book.data.id,
    bookItem: bookItem.data.id,
  }
}

beforeAll(async () => {
  await resetDatabase()
  companyA = await createCompany('Reformas Pons')
  companyB = await createCompany('Talleres Vidal')

  ownerA = await createUser(uniqueEmail('owner-a'))
  staffA = await createUser(uniqueEmail('staff-a'))
  ownerB = await createUser(uniqueEmail('owner-b'))
  await addMember(companyA, ownerA.id, 'owner')
  await addMember(companyA, staffA.id, 'staff')
  await addMember(companyB, ownerB.id, 'owner')

  await seed(companyA, ownerA, 'A')
  await seed(companyB, ownerB, 'B')

  // The client signs up after both companies quoted the address.
  shared = await createUser(sharedEmail)
})

afterAll(async () => {
  await resetDatabase()
})

describe('reading: a company sees its own rows and no other', () => {
  const tables = [
    'clients',
    'projects',
    'quotes',
    'quote_items',
    'quote_groups',
    'price_books',
    'price_book_groups',
    'price_book_items',
    'reference_counters',
    'company_settings',
    'company_members',
  ]

  for (const table of tables) {
    it(`${table}: staff of A read only A`, async () => {
      const { data, error } = await staffA.db.from(table).select('company_id')

      expect(error).toBeNull()
      expect((data ?? []).every((row) => row.company_id === companyA)).toBe(true)
    })
  }

  it('companies: staff of A see A and no other company', async () => {
    const { data } = await staffA.db.from('companies').select('id')

    expect(data).toEqual([{ id: companyA }])
  })

  it('quote_totals: staff of A total only A', async () => {
    const { data } = await staffA.db.from('quote_totals').select('quote_id')

    expect((data ?? []).map((row) => row.quote_id)).toEqual([made.A.quote])
  })
})

describe('writing: nothing lands in, or changes, another company', () => {
  it('refuses a client written into another company', async () => {
    const { error } = await staffA.db
      .from('clients')
      .insert({ company_id: companyB, email: uniqueEmail('intruso'), full_name: 'Intruso' })

    expect(error?.code).toBe('42501')
  })

  it("leaves another company's client untouched by an update aimed at it", async () => {
    const { data } = await staffA.db
      .from('clients')
      .update({ full_name: 'Cambiado' })
      .eq('id', made.B.client)
      .select('id')

    expect(data).toEqual([])
    const { data: after } = await admin.from('clients').select('full_name').eq('id', made.B.client).single()
    expect(after?.full_name).toBe('Jordi Pons')
  })

  it("leaves another company's quote in place after a delete aimed at it", async () => {
    await staffA.db.from('quotes').delete().eq('id', made.B.quote)

    const { data } = await admin.from('quotes').select('id').eq('id', made.B.quote)
    expect(data).toHaveLength(1)
  })

  it("refuses a line added to another company's price book", async () => {
    const { error } = await staffA.db
      .from('price_book_items')
      .insert({ price_book_id: made.B.book, name: 'Hora de oficial', unit_price: 1 })

    expect(error?.code).toBe('42501')
  })

  it("refuses a quote of A for B's client, even naming A", async () => {
    const { error } = await staffA.db
      .from('quotes')
      .insert({ company_id: companyA, client_id: made.B.client, title: 'Cruzado' })

    expect(error?.code).toBe('23503')
  })

  it("refuses moving a row to another company, even for someone in both", async () => {
    const both = await createUser(uniqueEmail('ambas'))
    await addMember(companyA, both.id, 'admin')
    await addMember(companyB, both.id, 'admin')

    const { error } = await both.db.from('clients').update({ company_id: companyB }).eq('id', made.A.client)

    expect(error?.code).toBe('23514')
  })
})

describe('errors say nothing about other companies', () => {
  it("answers a line for another company's sent quote exactly as for a quote that does not exist", async () => {
    const missing = '00000000-0000-4000-8000-000000000000'

    const foreign = await staffA.db.from('quote_items').insert({ quote_id: made.B.quote, name: 'x' })
    const nowhere = await staffA.db.from('quote_items').insert({ quote_id: missing, name: 'x' })

    expect(foreign.error?.code).toBe(nowhere.error?.code)
    expect(foreign.error?.message).toBe(`Quote ${made.B.quote} does not exist.`)
    expect(nowhere.error?.message).toBe(`Quote ${missing} does not exist.`)
  })

  it("answers a group for another company's quote the same way", async () => {
    const { error } = await staffA.db.from('quote_groups').insert({ quote_id: made.B.quote, name: 'x' })

    expect(error?.message).toBe(`Quote ${made.B.quote} does not exist.`)
  })

  it('lets two companies use the same client email without either learning of the other', async () => {
    // Both seeds wrote sharedEmail; neither saw a duplicate error.
    const { data } = await admin.from('clients').select('company_id').eq('email', sharedEmail)

    expect(new Set((data ?? []).map((row) => row.company_id))).toEqual(new Set([companyA, companyB]))
  })
})

describe('references', () => {
  it("refuses allocating another company's numbers", async () => {
    const { error } = await staffA.db.rpc('next_reference', { p_company: companyB, p_prefix: 'Q' })

    expect(error?.code).toBe('42501')
  })

  it('allocates the numbers of a company the caller works in', async () => {
    const { data, error } = await staffA.db.rpc('next_reference', { p_company: companyA, p_prefix: 'T' })

    expect(error).toBeNull()
    expect(data).toBe(`T-${new Date().getFullYear()}-0001`)
  })
})

describe('settings: members read, admins and owners change', () => {
  it('refuses staff a change to their own company settings', async () => {
    const { data } = await staffA.db
      .from('company_settings')
      .update({ tagline: 'Cambiado por staff' })
      .eq('company_id', companyA)
      .select('company_id')

    expect(data).toEqual([])
  })

  it('lets the owner change their company settings', async () => {
    const { data, error } = await ownerA.db
      .from('company_settings')
      .update({ tagline: 'Reformas integrales' })
      .eq('company_id', companyA)
      .select('tagline')

    expect(error).toBeNull()
    expect(data).toEqual([{ tagline: 'Reformas integrales' }])
  })

  it("refuses the owner a change to another company's settings", async () => {
    const { data } = await ownerA.db
      .from('company_settings')
      .update({ tagline: 'Intruso' })
      .eq('company_id', companyB)
      .select('company_id')

    expect(data).toEqual([])
  })
})

describe('a client of two companies', () => {
  it('was linked to the record each company made for their address', async () => {
    const { data } = await admin.from('clients').select('company_id').eq('user_id', shared.id)

    expect(new Set((data ?? []).map((row) => row.company_id))).toEqual(new Set([companyA, companyB]))
  })

  it('sees the quotes of both, each with the name of its company', async () => {
    const { data, error } = await shared.db.from('client_quotes').select('id, company_name')

    expect(error).toBeNull()
    expect(new Set(data)).toEqual(
      new Set([
        { id: made.A.quote, company_name: 'Reformas Pons' },
        { id: made.B.quote, company_name: 'Talleres Vidal' },
      ]),
    )
  })

  it('sees the lines and totals of both', async () => {
    const lines = await shared.db.from('client_quote_items').select('quote_id')
    const totals = await shared.db.from('client_quote_totals').select('quote_id')

    expect(new Set((lines.data ?? []).map((row) => row.quote_id))).toEqual(new Set([made.A.quote, made.B.quote]))
    expect(new Set((totals.data ?? []).map((row) => row.quote_id))).toEqual(new Set([made.A.quote, made.B.quote]))
  })

  it('reads nothing of the base tables', async () => {
    const { data } = await shared.db.from('quotes').select('id')

    expect(data).toEqual([])
  })
})

describe('accounts', () => {
  it('creates no client record for someone nobody has quoted', async () => {
    const stranger = await createUser(uniqueEmail('desconocido'))

    const { data } = await admin.from('clients').select('id').eq('user_id', stranger.id)

    expect(data).toEqual([])
  })

  it('links a record made after sign-up at the next sign-in', async () => {
    const email = uniqueEmail('despues')
    const later = await createUser(email)
    const { data: client } = await ownerA.db
      .from('clients')
      .insert({ company_id: companyA, email, full_name: 'Llega después' })
      .select('id, user_id')
      .single()
    // Typing the address tells staff nothing about whether it has an account.
    expect(client?.user_id).toBeNull()

    await later.db.auth.signInWithPassword({ email, password: 'test-password-123' })

    const { data: after } = await admin.from('clients').select('user_id').eq('id', client!.id).single()
    expect(after?.user_id).toBe(later.id)
  })
})

describe('profiles and co-workers', () => {
  it('lets a person change their own name', async () => {
    const { error } = await staffA.db.from('profiles').update({ full_name: 'Laia Ferrer' }).eq('id', staffA.id)

    expect(error).toBeNull()
  })

  it('refuses a person a change to their own role', async () => {
    const { error } = await staffA.db.from('profiles').update({ role: 'admin' }).eq('id', staffA.id)

    expect(error?.code).toBe('42501')
  })

  it("leaves a co-worker's profile untouched by an update aimed at it", async () => {
    await staffA.db.from('profiles').update({ full_name: 'Cambiado' }).eq('id', ownerA.id)

    const { data } = await admin.from('profiles').select('full_name').eq('id', ownerA.id).single()
    expect(data?.full_name).not.toBe('Cambiado')
  })

  it('shows the people of the same company and nobody else', async () => {
    const { data } = await staffA.db.from('profiles').select('id')
    const ids = new Set((data ?? []).map((row) => row.id))

    expect(ids.has(ownerA.id)).toBe(true)
    expect(ids.has(staffA.id)).toBe(true)
    expect(ids.has(ownerB.id)).toBe(false)
    expect(ids.has(shared.id)).toBe(false)
  })

  it('shows the members of the same company and nobody else', async () => {
    const { data } = await staffA.db.from('company_members').select('user_id')
    const ids = new Set((data ?? []).map((row) => row.user_id))

    expect(ids.has(ownerA.id)).toBe(true)
    expect(ids.has(ownerB.id)).toBe(false)
  })

  it('refuses a person adding themselves to another company', async () => {
    const { error } = await staffA.db
      .from('company_members')
      .insert({ company_id: companyB, user_id: staffA.id, role: 'owner' })

    expect(error?.code).toBe('42501')
  })
})

describe('anonymous visitors', () => {
  it('cannot leave a lead in any company', async () => {
    const { error } = await anonDb()
      .from('leads')
      .insert({ company_id: companyA, full_name: 'Anónimo', email: uniqueEmail('lead') })

    expect(error?.code).toBe('42501')
  })
})
