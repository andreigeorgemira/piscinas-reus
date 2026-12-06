import { describe, expect, it } from 'vitest'
import { hasRole, parseMemberships, pickActiveMembership } from './company-context'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'

describe('hasRole', () => {
  it('lets an owner do what an admin or staff member may', () => {
    expect(hasRole('owner', 'admin')).toBe(true)
    expect(hasRole('owner', 'staff')).toBe(true)
  })

  it('keeps staff out of what needs an admin', () => {
    expect(hasRole('staff', 'admin')).toBe(false)
    expect(hasRole('admin', 'owner')).toBe(false)
  })

  it('lets a role do what its own rank allows', () => {
    expect(hasRole('staff', 'staff')).toBe(true)
    expect(hasRole('admin', 'admin')).toBe(true)
  })
})

describe('pickActiveMembership', () => {
  const memberships = [
    { companyId: A, role: 'staff' as const },
    { companyId: B, role: 'owner' as const },
  ]

  it('honours the company the cookie names when the person works there', () => {
    expect(pickActiveMembership(memberships, B)).toEqual({ companyId: B, role: 'owner' })
  })

  it('falls back to the first company when the cookie names one they do not work in', () => {
    expect(pickActiveMembership(memberships, '33333333-3333-4333-8333-333333333333')).toEqual({
      companyId: A,
      role: 'staff',
    })
  })

  it('falls back to the first company when there is no cookie', () => {
    expect(pickActiveMembership(memberships, undefined)).toEqual({ companyId: A, role: 'staff' })
  })

  it('returns null for someone who works nowhere', () => {
    expect(pickActiveMembership([], A)).toBeNull()
  })
})

describe('parseMemberships', () => {
  it('reads rows from the database into memberships', () => {
    expect(parseMemberships([{ company_id: A, role: 'admin' }])).toEqual([
      { companyId: A, role: 'admin' },
    ])
  })

  it('drops rows with a role it does not know rather than guessing one', () => {
    expect(
      parseMemberships([
        { company_id: A, role: 'superuser' },
        { company_id: B, role: 'staff' },
      ]),
    ).toEqual([{ companyId: B, role: 'staff' }])
  })

  it('reads nothing from nothing', () => {
    expect(parseMemberships(null)).toEqual([])
  })
})
