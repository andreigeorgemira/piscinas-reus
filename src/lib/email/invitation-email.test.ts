import { describe, expect, it } from 'vitest'
import { buildInvitationEmail } from './invitation-email'

const BASE = {
  companyName: 'Reformas Pons',
  inviterName: 'Marta Pons',
  role: 'staff' as const,
  url: 'https://app.example/invite/abc123',
  productName: 'Partida',
}

describe('buildInvitationEmail', () => {
  it('names the company in the subject', () => {
    expect(buildInvitationEmail(BASE).subject).toBe('Marta Pons te invita a Reformas Pons')
  })

  it('falls back to the company when the inviter has no name', () => {
    expect(buildInvitationEmail({ ...BASE, inviterName: null }).subject).toBe('Invitación a Reformas Pons')
  })

  it('says the role, the link and who the link is for in the text part', () => {
    const { text } = buildInvitationEmail({ ...BASE, role: 'admin' })

    expect(text).toContain('como Administrador')
    expect(text).toContain(BASE.url)
    expect(text).toContain('Caduca en 14 días')
  })

  it('escapes names in the HTML part', () => {
    const { html } = buildInvitationEmail({ ...BASE, companyName: '<b>Pons</b> & Hijos' })

    expect(html).toContain('&lt;b&gt;Pons&lt;/b&gt; &amp; Hijos')
    expect(html).not.toContain('<b>Pons</b>')
  })
})
