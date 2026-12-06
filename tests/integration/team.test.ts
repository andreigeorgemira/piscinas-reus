import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { addMember, adminDb, anonDb, createCompany, createUser, resetDatabase, uniqueEmail } from './helpers/db'

/**
 * What 0022_team.sql promises: a company grows only by invitation, an
 * invitation is redeemed only by the address it was sent to, and the team is
 * managed by its admins and owner -- never by staff, never across companies.
 */
type Person = { id: string; db: SupabaseClient; email: string }

const admin = adminDb()
let companyA: string
let companyB: string
let owner: Person
let manager: Person
let staff: Person
let outsider: Person

async function person(prefix: string): Promise<Person> {
  const email = uniqueEmail(prefix)
  const { id, db } = await createUser(email)
  return { id, db, email }
}

async function invite(by: Person, email: string, role: 'admin' | 'staff' = 'staff', company = companyA) {
  return by.db.rpc('invite_to_company', { p_company: company, p_email: email, p_role: role })
}

/**
 * An invitation and its link token, the way the product makes them: the
 * admin's call gives back the invitation's id, and the server that emails
 * the link asks for its token with the service role.
 */
async function invited(by: Person, email: string, role: 'admin' | 'staff' = 'staff'): Promise<{ id: string; token: string }> {
  const { data: id, error } = await invite(by, email, role)
  if (error) throw error
  const { data: token, error: tokenError } = await admin.rpc('invitation_token', { p_invitation: id })
  if (tokenError) throw tokenError
  return { id: id as string, token: token as string }
}

beforeAll(async () => {
  await resetDatabase()
  companyA = await createCompany('Reformas Pons')
  companyB = await createCompany('Talleres Vidal')
  owner = await person('owner')
  manager = await person('manager')
  staff = await person('staff')
  outsider = await person('outsider')
  await addMember(companyA, owner.id, 'owner')
  await addMember(companyA, manager.id, 'admin')
  await addMember(companyA, staff.id, 'staff')
  await addMember(companyB, outsider.id, 'owner')
})

afterAll(async () => {
  await resetDatabase()
})

describe('inviting', () => {
  it('gives an admin the invitation, never its token', async () => {
    const { data, error } = await invite(manager, uniqueEmail('nuevo'))

    expect(error).toBeNull()
    expect(data).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('keeps the token from anyone signed in, the inviting admin included', async () => {
    const { data: id } = await invite(manager, uniqueEmail('sin-token'))

    const { error } = await manager.db.rpc('invitation_token', { p_invitation: id })

    expect(error?.code).toBe('42501')
  })

  it('stores the token only as a hash', async () => {
    const email = uniqueEmail('hash')
    const { token } = await invited(owner, email)

    const { data } = await admin.from('company_invitations').select('token_hash').eq('email', email).single()

    expect(data?.token_hash).not.toBe(token)
    expect(data?.token_hash).toMatch(/^[0-9a-f]{64}$/)
  })

  it('refuses staff', async () => {
    const { error } = await invite(staff, uniqueEmail('por-staff'))

    expect(error?.code).toBe('42501')
  })

  it("refuses an admin of another company", async () => {
    const { error } = await invite(outsider, uniqueEmail('cruzada'), 'staff', companyA)

    expect(error?.code).toBe('42501')
  })

  it('refuses an invitation to become owner', async () => {
    const { error } = await owner.db.rpc('invite_to_company', {
      p_company: companyA,
      p_email: uniqueEmail('dueno'),
      p_role: 'owner',
    })

    expect(error?.code).toBe('22023')
  })

  it('refuses an address that is not one', async () => {
    const { error } = await invite(owner, 'no es un correo')

    expect(error?.code).toBe('22023')
  })

  it('replaces a pending invitation to the same address, so the old link stops working', async () => {
    const email = uniqueEmail('dos-veces')
    const { token: first } = await invited(owner, email)
    const { token: second } = await invited(owner, email)

    const old = await anonDb().rpc('invitation_preview', { p_token: first })
    const current = await anonDb().rpc('invitation_preview', { p_token: second })

    expect(old.data).toBeNull()
    expect(current.data?.email).toBe(email)
  })

  it('refuses inviting someone who is already in the team', async () => {
    const { error } = await invite(manager, staff.email.toUpperCase(), 'admin')

    expect(error?.code).toBe('23505')
  })

  it("leaves a pending owner invitation alone when an admin invites the same address", async () => {
    const ownerEmail = uniqueEmail('dueno-pendiente')
    const { data: created } = await admin.rpc('create_company', { p_trade_name: 'Cristalería Font', p_owner_email: ownerEmail })
    const { company_id: newCompany, token } = (created as { company_id: string; token: string }[])[0]!
    const newAdmin = await person('admin-nuevo')
    await addMember(newCompany, newAdmin.id, 'admin')

    const replaced = await invite(newAdmin, ownerEmail, 'staff', newCompany)
    const { data: row } = await admin.from('company_invitations').select('id').eq('company_id', newCompany).eq('email', ownerEmail).single()
    const revoked = await newAdmin.db.rpc('revoke_invitation', { p_invitation: row!.id })

    expect(replaced.error?.code).toBe('42501')
    expect(revoked.error?.code).toBe('42501')
    const { data: preview } = await anonDb().rpc('invitation_preview', { p_token: token })
    expect(preview?.role).toBe('owner')
  })

  it('stops issuing links once a company has sent its daily allowance', async () => {
    const busy = await createCompany('Envíos Masivos')
    const busyAdmin = await person('envios')
    await addMember(busy, busyAdmin.id, 'admin')
    await admin
      .from('invitation_sends')
      .insert(Array.from({ length: 100 }, () => ({ company_id: busy })))
    const { data: id } = await invite(busyAdmin, uniqueEmail('uno-mas'), 'staff', busy)

    const { error } = await admin.rpc('invitation_token', { p_invitation: id })

    expect(error?.code).toBe('54000')
  })

  it('shows pending invitations to admins, without their hash', async () => {
    const email = uniqueEmail('pendiente')
    await invite(manager, email)

    const { data, error } = await manager.db.from('company_invitations').select('email, role').eq('email', email)
    const hash = await manager.db.from('company_invitations').select('token_hash')

    expect(error).toBeNull()
    expect(data).toEqual([{ email, role: 'staff' }])
    expect(hash.error?.code).toBe('42501')
  })

  it('hides invitations from staff and from other companies', async () => {
    const mine = await staff.db.from('company_invitations').select('id')
    const theirs = await outsider.db.from('company_invitations').select('id')

    expect(mine.data).toEqual([])
    expect(theirs.data).toEqual([])
  })
})

describe('reading an invitation', () => {
  it('tells whoever holds the token which company and role it is for', async () => {
    const email = uniqueEmail('vista')
    const { token } = await invited(owner, email, 'admin')

    const { data, error } = await anonDb().rpc('invitation_preview', { p_token: token })

    expect(error).toBeNull()
    expect(data).toEqual({ company_name: 'Reformas Pons', role: 'admin', email })
  })

  it('tells nothing to a token that does not exist', async () => {
    const { data } = await anonDb().rpc('invitation_preview', { p_token: 'f'.repeat(64) })

    expect(data).toBeNull()
  })

  it('tells nothing once the invitation has expired', async () => {
    const email = uniqueEmail('caducada')
    const { token } = await invited(owner, email)
    await admin
      .from('company_invitations')
      .update({ expires_at: new Date(Date.now() - 1000).toISOString() })
      .eq('email', email)

    const { data } = await anonDb().rpc('invitation_preview', { p_token: token })

    expect(data).toBeNull()
  })
})

describe('accepting', () => {
  it('makes the invited person a member with the role they were invited to', async () => {
    const newcomer = await person('acepta')
    const { token } = await invited(owner, newcomer.email, 'admin')

    const { data, error } = await newcomer.db.rpc('accept_invitation', { p_token: token })

    expect(error).toBeNull()
    expect(data).toBe(companyA)
    const { data: member } = await admin
      .from('company_members')
      .select('role')
      .eq('company_id', companyA)
      .eq('user_id', newcomer.id)
      .single()
    expect(member?.role).toBe('admin')
  })

  it('works only once', async () => {
    const newcomer = await person('una-vez')
    const { token } = await invited(owner, newcomer.email)
    await newcomer.db.rpc('accept_invitation', { p_token: token })

    const again = await newcomer.db.rpc('accept_invitation', { p_token: token })

    expect(again.error?.code).toBe('P0002')
  })

  it('refuses anyone but the address it was sent to', async () => {
    const email = uniqueEmail('para-otro')
    const { token } = await invited(owner, email)

    const { error } = await outsider.db.rpc('accept_invitation', { p_token: token })

    expect(error?.code).toBe('42501')
    const { data } = await admin.from('company_members').select('user_id').eq('company_id', companyA).eq('user_id', outsider.id)
    expect(data).toEqual([])
  })

  it('matches the address regardless of letter case', async () => {
    const newcomer = await person('mayusculas')
    const { token } = await invited(owner, newcomer.email.toUpperCase())

    const { error } = await newcomer.db.rpc('accept_invitation', { p_token: token })

    expect(error).toBeNull()
  })

  it('stops the old link when a new token is issued', async () => {
    const { id, token: old } = await invited(owner, uniqueEmail('reenvio'))
    await admin.rpc('invitation_token', { p_invitation: id })

    const { data } = await anonDb().rpc('invitation_preview', { p_token: old })

    expect(data).toBeNull()
  })

  it('refuses an anonymous visitor', async () => {
    const { token } = await invited(owner, uniqueEmail('anonimo'))

    const { error } = await anonDb().rpc('accept_invitation', { p_token: token })

    expect(error?.code).toBe('42501')
  })
})

describe('the team', () => {
  it('lists the members of the company with name, email and role', async () => {
    const { data, error } = await staff.db.rpc('company_team', { p_company: companyA })

    expect(error).toBeNull()
    const emails = (data as { email: string; role: string }[]).map((row) => row.email)
    expect(emails).toContain(owner.email)
    expect(emails).toContain(staff.email)
    expect(emails).not.toContain(outsider.email)
  })

  it("refuses the team of a company the caller does not work in", async () => {
    const { error } = await outsider.db.rpc('company_team', { p_company: companyA })

    expect(error?.code).toBe('42501')
  })
})

describe('roles', () => {
  it('lets an admin make staff an admin and back', async () => {
    const colleague = await person('ascenso')
    await addMember(companyA, colleague.id, 'staff')

    const up = await manager.db.rpc('set_member_role', { p_company: companyA, p_user: colleague.id, p_role: 'admin' })
    const down = await manager.db.rpc('set_member_role', { p_company: companyA, p_user: colleague.id, p_role: 'staff' })

    expect(up.error).toBeNull()
    expect(down.error).toBeNull()
  })

  it('refuses staff', async () => {
    const { error } = await staff.db.rpc('set_member_role', { p_company: companyA, p_user: manager.id, p_role: 'staff' })

    expect(error?.code).toBe('42501')
  })

  it("refuses changing the owner's role", async () => {
    const { error } = await manager.db.rpc('set_member_role', { p_company: companyA, p_user: owner.id, p_role: 'staff' })

    expect(error?.code).toBe('42501')
  })

  it('refuses making anyone owner', async () => {
    const { error } = await owner.db.rpc('set_member_role', { p_company: companyA, p_user: manager.id, p_role: 'owner' })

    expect(error?.code).toBe('22023')
  })

  it('refuses changing your own role', async () => {
    const { error } = await manager.db.rpc('set_member_role', { p_company: companyA, p_user: manager.id, p_role: 'staff' })

    expect(error?.code).toBe('42501')
  })
})

describe('removing', () => {
  it('lets an admin remove a colleague', async () => {
    const leaving = await person('se-va')
    await addMember(companyA, leaving.id, 'staff')

    const { error } = await manager.db.rpc('remove_member', { p_company: companyA, p_user: leaving.id })

    expect(error).toBeNull()
    const { data } = await admin.from('company_members').select('user_id').eq('user_id', leaving.id)
    expect(data).toEqual([])
  })

  it('refuses removing the owner or yourself', async () => {
    const theOwner = await manager.db.rpc('remove_member', { p_company: companyA, p_user: owner.id })
    const self = await manager.db.rpc('remove_member', { p_company: companyA, p_user: manager.id })

    expect(theOwner.error?.code).toBe('42501')
    expect(self.error?.code).toBe('42501')
  })

  it('refuses staff and other companies', async () => {
    const byStaff = await staff.db.rpc('remove_member', { p_company: companyA, p_user: manager.id })
    const byOutsider = await outsider.db.rpc('remove_member', { p_company: companyA, p_user: staff.id })

    expect(byStaff.error?.code).toBe('42501')
    expect(byOutsider.error?.code).toBe('42501')
  })

  it('lets an admin withdraw a pending invitation', async () => {
    const { id, token } = await invited(manager, uniqueEmail('retirada'))

    const { error } = await manager.db.rpc('revoke_invitation', { p_invitation: id })

    expect(error).toBeNull()
    const { data } = await anonDb().rpc('invitation_preview', { p_token: token })
    expect(data).toBeNull()
  })
})

describe('creating a company', () => {
  it('is for the operator only', async () => {
    const { error } = await owner.db.rpc('create_company', {
      p_trade_name: 'Mi segunda empresa',
      p_owner_email: owner.email,
    })

    expect(error?.code).toBe('42501')
  })

  it('makes the company, its settings, a first price book and an owner invitation', async () => {
    const ownerEmail = uniqueEmail('nuevo-dueno')

    const { data, error } = await admin.rpc('create_company', {
      p_trade_name: 'Electricidad Roig',
      p_owner_email: ownerEmail,
    })

    expect(error).toBeNull()
    const { company_id: companyId, token } = (data as { company_id: string; token: string }[])[0]!
    const settings = await admin.from('company_settings').select('trade_name, default_vat_rate').eq('company_id', companyId).single()
    const books = await admin.from('price_books').select('name').eq('company_id', companyId)
    const preview = await anonDb().rpc('invitation_preview', { p_token: token })
    expect(settings.data).toEqual({ trade_name: 'Electricidad Roig', default_vat_rate: 21 })
    expect(books.data).toEqual([{ name: 'Tarifario general' }])
    expect(preview.data).toEqual({ company_name: 'Electricidad Roig', role: 'owner', email: ownerEmail })
  })
})
