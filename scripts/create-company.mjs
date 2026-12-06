#!/usr/bin/env node
/**
 * Creates a company and prints the link its owner uses to get in.
 *
 *   node --env-file=.env.local scripts/create-company.mjs "Reformas Pons" marta@reformaspons.es
 *
 * The product is invite only: companies are not signed up for. This is the
 * operator's door, and it needs the service role (create_company in
 * supabase/migrations/0022_team.sql is executable by nobody else). It makes
 * the company with its settings (VAT 21 %) and an empty "Tarifario general",
 * and an owner invitation for the address given, valid for 14 days.
 *
 * The link is printed, not emailed: send it to the owner yourself, through a
 * channel you trust. Whoever holds it can create the owner's account.
 *
 * Needs NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and SITE_URL.
 */
import { createClient } from '@supabase/supabase-js'

const [tradeName, ownerEmail] = process.argv.slice(2).map((value) => value?.trim())

if (!tradeName || !ownerEmail) {
  console.error('Usage: node --env-file=.env.local scripts/create-company.mjs "<trade name>" <owner email>')
  process.exit(1)
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
const siteUrl = process.env.SITE_URL
const missing = Object.entries({ NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey, SITE_URL: siteUrl })
  .filter(([, value]) => !value)
  .map(([name]) => name)
if (missing.length > 0) {
  console.error(`Missing environment: ${missing.join(', ')}`)
  process.exit(1)
}

const supabase = createClient(url, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } })
const { data, error } = await supabase.rpc('create_company', { p_trade_name: tradeName, p_owner_email: ownerEmail })

if (error) {
  console.error(`Could not create the company: ${error.message}`)
  process.exit(1)
}

const [{ company_id: companyId, token }] = data
console.log(`Company:  ${tradeName} (${companyId})`)
console.log(`Owner:    ${ownerEmail}`)
console.log(`Link:     ${new URL(`/invite/${token}`, siteUrl).toString()}`)
console.log('Valid for 14 days. Send it to the owner yourself; whoever holds it can create their account.')
