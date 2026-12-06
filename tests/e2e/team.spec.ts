import { expect, test, type Page } from '@playwright/test'
import { addMember, adminDb, createCompany, createUser, uniqueEmail } from '../integration/helpers/db'

/**
 * The team, end to end: an owner invites from Equipo, the invited person
 * makes their account from the link and lands in the company, staff never
 * reach Equipo, and someone in two companies moves between them.
 *
 * Email is not sent in e2e (RESEND_API_KEY is blank in playwright.config.ts),
 * and the token never reaches the inviter by design, so the acceptance test
 * asks for a link token the way the server does, with the service role.
 */
const password = 'test-password-123'
const ownerEmail = uniqueEmail('team-owner')
const staffEmail = uniqueEmail('team-staff')
const companyA = `Reformas Pons ${Date.now()}`
const companyB = `Talleres Vidal ${Date.now()}`
let companyAId: string
let companyBId: string
let ownerDb: Awaited<ReturnType<typeof createUser>>['db']

test.beforeAll(async () => {
  companyAId = await createCompany(companyA)
  companyBId = await createCompany(companyB)
  const owner = await createUser(ownerEmail, password)
  ownerDb = owner.db
  await addMember(companyAId, owner.id, 'owner')
  await addMember(companyBId, owner.id, 'admin')
  const staff = await createUser(staffEmail, password)
  await addMember(companyAId, staff.id, 'staff')
})

test.afterAll(async () => {
  await adminDb().from('companies').delete().in('id', [companyAId, companyBId])
})

/**
 * Which company the panel is in, read from a tab title ("Clientes · <trade
 * name>"). The dashboard's own title is the bare "Panel": a layout's title
 * template applies to the segments below it, not to its own page.
 */
async function expectCompany(page: Page, tradeName: string) {
  await page.goto('/admin/clients')
  await expect(page).toHaveTitle(`Clientes · ${tradeName}`)
}

async function signIn(page: Page, email: string) {
  await page.goto('/login')
  await page.getByLabel('Correo electrónico').fill(email)
  await page.getByLabel('Contraseña').fill(password)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page).toHaveURL(/\/admin$/)
}

test('an owner invites a colleague from Equipo and can withdraw the invitation', async ({ page }) => {
  const invitee = uniqueEmail('team-invitee')
  await signIn(page, ownerEmail)

  await page.getByRole('link', { name: 'Equipo' }).click()
  await expect(page.getByRole('heading', { name: 'Equipo' })).toBeVisible()
  await page.getByLabel('Correo').fill(invitee)
  await page.getByLabel('Permisos', { exact: true }).selectOption('admin')
  await page.getByRole('button', { name: 'Enviar invitación' }).click()

  // No email in e2e: the screen says the invitation exists and the mail did not go.
  await expect(page.getByRole('status').filter({ hasText: `La invitación a ${invitee} está creada` })).toBeVisible()
  const pending = page.getByRole('list', { name: 'Invitaciones pendientes' })
  await expect(pending.getByText(invitee)).toBeVisible()

  await pending.getByRole('listitem').filter({ hasText: invitee }).getByRole('button', { name: 'Retirar' }).click()
  await page.getByRole('button', { name: 'Retirar invitación' }).click()
  await expect(page.getByRole('list', { name: 'Invitaciones pendientes' })).toHaveCount(0)
})

test('an invited person makes their account from the link and lands in the company', async ({ page }) => {
  const invitee = uniqueEmail('team-newcomer')
  const { data: invitationId, error } = await ownerDb.rpc('invite_to_company', {
    p_company: companyAId,
    p_email: invitee,
    p_role: 'staff',
  })
  expect(error).toBeNull()
  const { data: token } = await adminDb().rpc('invitation_token', { p_invitation: invitationId })

  await page.goto(`/invite/${token}`)
  await expect(page.getByRole('heading', { name: `Únete a ${companyA}` })).toBeVisible()
  await page.getByLabel('Tu nombre').fill('Laia Serra')
  await page.getByLabel('Contraseña').fill('una-clave-segura')
  await page.getByRole('button', { name: 'Crear cuenta y unirme' }).click()

  await expect(page).toHaveURL(/\/admin$/)
  await expectCompany(page, companyA)
  // Staff: the work, but neither Equipo nor Ajustes.
  const nav = page.getByRole('navigation', { name: 'Principal' })
  await expect(nav.getByRole('link', { name: 'Presupuestos' })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Equipo' })).toHaveCount(0)
  await expect(nav.getByRole('link', { name: 'Ajustes' })).toHaveCount(0)

  // The link is spent.
  await page.goto(`/invite/${token}`)
  await expect(page.getByRole('heading', { name: 'Esta invitación ya no sirve' })).toBeVisible()
})

test('staff are sent back from Equipo', async ({ page }) => {
  await signIn(page, staffEmail)

  await page.goto('/admin/team')

  await expect(page).toHaveURL(/\/admin$/)
})

test('someone in two companies moves between them from the account menu', async ({ page }) => {
  await signIn(page, ownerEmail)
  await expectCompany(page, companyA)

  await page.getByRole('button', { name: /^Cuenta de/ }).first().click()
  await page.getByRole('button', { name: companyB }).click()

  await expect(page).toHaveURL(/\/admin$/)
  await expectCompany(page, companyB)
})
