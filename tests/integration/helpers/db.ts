import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/**
 * Fixed local development credentials printed by `supabase start`. They are
 * identical on every machine and grant access to nothing but the local
 * container, so committing them is intentional.
 */
export const LOCAL_URL = 'http://127.0.0.1:54321'
export const LOCAL_SERVICE_KEY =
  process.env.SUPABASE_LOCAL_SERVICE_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU'
export const LOCAL_ANON_KEY =
  process.env.SUPABASE_LOCAL_ANON_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'

/** Service-role client. Bypasses RLS. Use it only to arrange fixtures. */
export function adminDb(): SupabaseClient {
  return createClient(LOCAL_URL, LOCAL_SERVICE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

/** Anonymous client. Exactly what an unauthenticated visitor gets. */
export function anonDb(): SupabaseClient {
  return createClient(LOCAL_URL, LOCAL_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

/**
 * Creates a confirmed auth user and returns a client authenticated as them.
 * Confirming immediately mirrors production, where the account-linking
 * trigger only fires once the email is verified.
 */
export async function createUser(
  email: string,
  password = 'test-password-123',
): Promise<{ id: string; db: SupabaseClient }> {
  const admin = adminDb()
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  })
  if (error) throw error

  const db = createClient(LOCAL_URL, LOCAL_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const signIn = await db.auth.signInWithPassword({ email, password })
  if (signIn.error) throw signIn.error

  return { id: data.user.id, db }
}

export type CompanyRole = 'owner' | 'admin' | 'staff'

/**
 * The company 0020_companies.sql made from the data that was already there.
 * Fixtures that do not care which company they belong to land in it, and
 * resetDatabase keeps it.
 */
let cachedDefaultCompany: string | null = null

export async function defaultCompanyId(): Promise<string> {
  if (cachedDefaultCompany) return cachedDefaultCompany
  const { data, error } = await adminDb()
    .from('companies')
    .select('id')
    .order('created_at')
    .order('id')
    .limit(1)
    .single()
  if (error) throw error
  cachedDefaultCompany = data.id as string
  return cachedDefaultCompany
}

/** A second (third, ...) company with its own settings row. */
export async function createCompany(tradeName = 'Talleres Vidal'): Promise<string> {
  const admin = adminDb()
  const { data, error } = await admin.from('companies').insert({}).select('id').single()
  if (error) throw error
  const settings = await admin
    .from('company_settings')
    .insert({ company_id: data.id, trade_name: tradeName })
  if (settings.error) throw settings.error
  return data.id as string
}

/**
 * A client with a portal account, made the way it happens in the product: a
 * company writes the client record first, and the account that confirms the
 * same address adopts it (handle_confirmed_user, 0021). Confirming an account
 * creates no client record on its own.
 */
export async function createClientUser(
  email: string,
  companyId?: string,
  fullName = 'Cliente de prueba',
): Promise<{ id: string; db: SupabaseClient }> {
  const { error } = await adminDb()
    .from('clients')
    .insert({ company_id: companyId ?? (await defaultCompanyId()), email, full_name: fullName })
  if (error) throw error
  return createUser(email)
}

/** Makes a user a member of a company. */
export async function addMember(
  companyId: string,
  userId: string,
  role: CompanyRole = 'admin',
): Promise<void> {
  const { error } = await adminDb()
    .from('company_members')
    .upsert({ company_id: companyId, user_id: userId, role }, { onConflict: 'company_id,user_id' })
  if (error) throw error
}

/**
 * Promotes a user to staff of the default company, as an admin.
 *
 * Writes both the old marker (profiles.role, still read by is_admin()) and the
 * membership that replaces it, so every suite keeps working while the two
 * live side by side.
 */
export async function makeAdmin(userId: string): Promise<void> {
  const { error } = await adminDb()
    .from('profiles')
    .update({ role: 'admin' })
    .eq('id', userId)
  if (error) throw error
  await addMember(await defaultCompanyId(), userId, 'admin')
}

/** Deletes every row created by tests, in foreign-key-safe order. */
export async function resetDatabase(): Promise<void> {
  const admin = adminDb()

  // Migration 0009 freezes quote_items once its quote leaves 'draft'. Test
  // fixtures deliberately leave quotes in 'sent' (and similar) status, so
  // deleting their items below would otherwise be refused by that trigger.
  // Reopening every quote first clears it for cleanup; this runs before any
  // table is deleted, so it never races the per-table deletes that follow.
  const { error: reopenError } = await admin
    .from('quotes')
    .update({ status: 'draft' })
    .gte('created_at', '1900-01-01')
  if (reopenError) throw reopenError

  for (const table of [
    'quote_items',
    'quotes',
    'projects',
    'leads',
    'price_book_items',
    'price_book_groups',
    'clients',
  ]) {
    const { error } = await admin
      .from(table)
      .delete()
      .gte('created_at', '1900-01-01')
    if (error && error.code !== 'PGRST116') throw error
  }
  // Companies the tests made, with what they own. Settings, members and
  // reference counters go with their company; price books are restricted,
  // so they go first.
  const keep = await defaultCompanyId()
  const books = await admin.from('price_books').delete().neq('company_id', keep)
  if (books.error) throw books.error
  const companies = await admin.from('companies').delete().neq('id', keep)
  if (companies.error) throw companies.error

  const { data } = await admin.auth.admin.listUsers()
  for (const user of data?.users ?? []) {
    await admin.auth.admin.deleteUser(user.id)
  }
}

/** Unique email per test run, so parallel runs never collide. */
export function uniqueEmail(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`
}
