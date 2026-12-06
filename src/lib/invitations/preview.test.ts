import { describe, expect, it } from 'vitest'
import { isInvitationToken, isSameAddress, parseInvitationPreview } from './preview'

describe('isInvitationToken', () => {
  it('accepts 64 lowercase hex characters', () => {
    expect(isInvitationToken('a'.repeat(64))).toBe(true)
  })

  it('refuses anything that could be a path or a guess of another shape', () => {
    expect(isInvitationToken('../admin')).toBe(false)
    expect(isInvitationToken('A'.repeat(64))).toBe(false)
    expect(isInvitationToken('a'.repeat(63))).toBe(false)
    expect(isInvitationToken(null)).toBe(false)
  })
})

describe('parseInvitationPreview', () => {
  it('reads an open invitation', () => {
    expect(parseInvitationPreview({ company_name: 'Reformas Pons', role: 'admin', email: 'a@b.es' })).toEqual({
      companyName: 'Reformas Pons',
      role: 'admin',
      email: 'a@b.es',
    })
  })

  it('answers null for no invitation or an unknown role', () => {
    expect(parseInvitationPreview(null)).toBeNull()
    expect(parseInvitationPreview({ company_name: 'X', role: 'superuser', email: 'a@b.es' })).toBeNull()
  })
})

describe('isSameAddress', () => {
  it('ignores case and surrounding spaces', () => {
    expect(isSameAddress(' Marta@Pons.es ', 'marta@pons.es')).toBe(true)
  })

  it('is false for another address or none', () => {
    expect(isSameAddress('otra@pons.es', 'marta@pons.es')).toBe(false)
    expect(isSameAddress(undefined, 'marta@pons.es')).toBe(false)
  })
})
