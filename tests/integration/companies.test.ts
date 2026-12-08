import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  addMember,
  adminDb,
  anonDb,
  createCompany,
  createUser,
  makeAdmin,
  resetDatabase,
  uniqueEmail,
} from './helpers/db'

/**
 * What 0020_companies.sql promises: every row belongs to exactly one company,
 * and the schema itself -- not the application -- keeps one company's rows
 * from pointing at another's.
 *
 * Most fixtures are arranged with the service role, which RLS does not bind,
 * so a refusal here comes from a constraint or a trigger, never from a policy.
 * Quotes are the exception: their access token comes from a function only
 * staff may call, so they are written by a staff member who works in both
 * companies -- someone the policies let through, which leaves the schema as
 * the only thing that can refuse.
 */
const admin = adminDb()
let companyA: string
let companyB: string
let staff: SupabaseClient
let staffId: string

async function insertClient(companyId: string, email = uniqueEmail('cliente')) {
  const { data, error } = await admin
    .from('clients')
    .insert({ company_id: companyId, email, full_name: 'Marta Soler' })
    .select('id')
    .single()
  if (error) throw error
  return data.id as string
}

async function insertQuote(companyId: string, clientId: string | null = null) {
  const { data, error } = await staff
    .from('quotes')
    .insert({ company_id: companyId, client_id: clientId, title: 'Reforma de cocina' })
    .select('id, reference, company_id')
    .single()
  if (error) throw error
  return data as { id: string; reference: string; company_id: string }
}

async function insertBook(companyId: string, name = 'Tarifa general') {
  const { data, error } = await admin
    .from('price_books')
    .insert({ company_id: companyId, name })
    .select('id')
    .single()
  if (error) throw error
  return data.id as string
}

beforeAll(async () => {
  await resetDatabase()
  companyA = await createCompany('Reformas Pons')
  companyB = await createCompany('Talleres Vidal')
  const worker = await createUser(uniqueEmail('staff-ambas'))
  await makeAdmin(worker.id)
  await addMember(companyA, worker.id, 'admin')
  await addMember(companyB, worker.id, 'admin')
  staff = worker.db
  staffId = worker.id
})

afterAll(async () => {
  await resetDatabase()
})

describe('rows cannot point across companies', () => {
  it("refuses a quote for another company's client", async () => {
    const clientOfB = await insertClient(companyB)

    const { error } = await staff
      .from('quotes')
      .insert({ company_id: companyA, client_id: clientOfB, title: 'Reforma de baño' })

    expect(error?.code).toBe('23503')
  })

  it("refuses a project for another company's client", async () => {
    const clientOfB = await insertClient(companyB)

    const { error } = await staff
      .from('projects')
      .insert({ company_id: companyA, client_id: clientOfB, name: 'Obra' })

    expect(error?.code).toBe('23503')
  })

  it("refuses a quote line linked to another company's price book line", async () => {
    const bookOfB = await insertBook(companyB, 'Tarifa B')
    const { data: itemOfB, error: itemError } = await admin
      .from('price_book_items')
      .insert({ price_book_id: bookOfB, name: 'Hora de oficial', unit_price: 35 })
      .select('id')
      .single()
    if (itemError) throw itemError
    const quote = await insertQuote(companyA)

    const { error } = await admin
      .from('quote_items')
      .insert({ quote_id: quote.id, price_book_item_id: itemOfB.id, name: 'Hora de oficial' })

    expect(error?.code).toBe('23503')
  })
})

describe('lines belong to the company of what they hang from', () => {
  it('stamps a quote line with the company of its quote', async () => {
    const quote = await insertQuote(companyB)

    const { data, error } = await admin
      .from('quote_items')
      .insert({ quote_id: quote.id, name: 'Desplazamiento' })
      .select('company_id')
      .single()

    expect(error).toBeNull()
    expect(data?.company_id).toBe(companyB)
  })

  it('ignores a company the caller names that is not the quote company', async () => {
    const quote = await insertQuote(companyB)

    const { data, error } = await admin
      .from('quote_items')
      .insert({ quote_id: quote.id, company_id: companyA, name: 'Desplazamiento' })
      .select('company_id')
      .single()

    expect(error).toBeNull()
    expect(data?.company_id).toBe(companyB)
  })

  it('stamps a quote group, a price book group and a price book line', async () => {
    const quote = await insertQuote(companyB)
    const book = await insertBook(companyB, 'Tarifa grupos')

    const group = await admin
      .from('quote_groups')
      .insert({ quote_id: quote.id, name: 'Materiales' })
      .select('company_id')
      .single()
    const bookGroup = await admin
      .from('price_book_groups')
      .insert({ price_book_id: book, name: 'Mano de obra' })
      .select('company_id')
      .single()
    const bookItem = await admin
      .from('price_book_items')
      .insert({ price_book_id: book, name: 'Hora de peón', unit_price: 25 })
      .select('company_id')
      .single()

    expect(group.data?.company_id).toBe(companyB)
    expect(bookGroup.data?.company_id).toBe(companyB)
    expect(bookItem.data?.company_id).toBe(companyB)
  })
})

describe('what was unique is unique per company', () => {
  it('lets two companies hold a client with the same email, but not one company twice', async () => {
    const email = uniqueEmail('compartido')
    await insertClient(companyA, email)
    await insertClient(companyB, email)

    const { error } = await admin
      .from('clients')
      .insert({ company_id: companyA, email, full_name: 'Otra vez' })

    expect(error?.code).toBe('23505')
  })

  it('lets two companies hold a price book with the same name', async () => {
    await insertBook(companyA, 'Tarifa 2027')
    await insertBook(companyB, 'Tarifa 2027')

    const { error } = await admin
      .from('price_books')
      .insert({ company_id: companyA, name: 'Tarifa 2027' })

    expect(error?.code).toBe('23505')
  })
})

describe('references are numbered per company', () => {
  it('starts every new company at 0001 and counts each on its own', async () => {
    const year = new Date().getFullYear()
    const freshA = await createCompany('Cristalería Mas')
    const freshB = await createCompany('Fontanería Roig')
    await addMember(freshA, staffId, 'admin')
    await addMember(freshB, staffId, 'admin')

    const firstA = await insertQuote(freshA)
    const firstB = await insertQuote(freshB)
    const secondA = await insertQuote(freshA)

    expect(firstA.reference).toBe(`Q-${year}-0001`)
    expect(firstB.reference).toBe(`Q-${year}-0001`)
    expect(secondA.reference).toBe(`Q-${year}-0002`)
  })

  it('numbers the project an accepted quote opens within the quote company', async () => {
    const year = new Date().getFullYear()
    const fresh = await createCompany('Carpintería Ferrer')
    await addMember(fresh, staffId, 'admin')
    const client = await insertClient(fresh)
    const quote = await insertQuote(fresh, client)
    await admin.from('quote_items').insert({ quote_id: quote.id, name: 'Puerta', unit_price: 300 })
    const sent = await staff.rpc('set_quote_status', { p_quote_id: quote.id, p_status: 'sent' })
    if (sent.error) throw sent.error

    const accepted = await staff.rpc('set_quote_status', {
      p_quote_id: quote.id,
      p_status: 'accepted',
    })

    expect(accepted.error).toBeNull()
    const { data } = await admin
      .from('projects')
      .select('company_id, reference')
      .eq('client_id', client)
      .single()
    expect(data).toEqual({ company_id: fresh, reference: `P-${year}-0001` })
  })
})

describe('the public link prints the letterhead of the quote company', () => {
  it('shows company B on a quote of company B', async () => {
    const client = await insertClient(companyB)
    const quote = await insertQuote(companyB, client)
    await admin.from('quote_items').insert({ quote_id: quote.id, name: 'Revisión', unit_price: 95 })
    const sent = await staff.rpc('set_quote_status', { p_quote_id: quote.id, p_status: 'sent' })
    if (sent.error) throw sent.error
    const { data: row } = await admin
      .from('quotes')
      .select('access_token')
      .eq('id', quote.id)
      .single()

    const { data, error } = await anonDb().rpc('quote_by_token', { p_token: row!.access_token })

    expect(error).toBeNull()
    expect(data.company.trade_name).toBe('Talleres Vidal')
  })
})

describe('memberships', () => {
  let member: { id: string; db: SupabaseClient }

  beforeAll(async () => {
    member = await createUser(uniqueEmail('miembro'))
    await addMember(companyA, member.id, 'staff')
  })

  it('shows a member the members of their company and nobody from another', async () => {
    const other = await createUser(uniqueEmail('otro'))
    await addMember(companyB, other.id, 'owner')

    const { data, error } = await member.db.from('company_members').select('company_id, user_id')

    expect(error).toBeNull()
    expect((data ?? []).every((row) => row.company_id === companyA)).toBe(true)
    expect((data ?? []).some((row) => row.user_id === member.id)).toBe(true)
    expect((data ?? []).some((row) => row.user_id === other.id)).toBe(false)
  })

  it('shows a member the companies they belong to and no other', async () => {
    const { data, error } = await member.db.from('companies').select('id')

    expect(error).toBeNull()
    expect(data).toEqual([{ id: companyA }])
  })

  it('refuses a user who tries to make themselves a member', async () => {
    const { error } = await member.db
      .from('company_members')
      .insert({ company_id: companyB, user_id: member.id, role: 'owner' })

    expect(error?.code).toBe('42501')
  })

  it('refuses a member who tries to promote themselves', async () => {
    const { data } = await member.db
      .from('company_members')
      .update({ role: 'owner' })
      .eq('company_id', companyA)
      .select()

    expect(data ?? []).toEqual([])
    const { data: after } = await admin
      .from('company_members')
      .select('role')
      .eq('company_id', companyA)
      .eq('user_id', member.id)
      .single()
    expect(after?.role).toBe('staff')
  })

  it('makes a test admin an admin member of the default company', async () => {
    const staff = await createUser(uniqueEmail('staff'))
    await makeAdmin(staff.id)

    const { data } = await staff.db.from('company_members').select('role').eq('user_id', staff.id)

    expect(data).toEqual([{ role: 'admin' }])
  })

  it('refuses anonymous visitors both tables', async () => {
    const anon = anonDb()

    const companies = await anon.from('companies').select('id')
    const members = await anon.from('company_members').select('user_id')

    expect(companies.error?.code).toBe('42501')
    expect(members.error?.code).toBe('42501')
  })
})
