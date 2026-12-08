# Partida

A quoting product for trades and small businesses: price books, quotes the
client signs from their phone, and a portal where clients find what each company
sent them. Many companies use one deployment; each sees only its own data.

The product's name is configuration, not code: set `NEXT_PUBLIC_PRODUCT_NAME`
(see `.env.example`); without it the app calls itself Partida. Each company's
own name, from its Ajustes, is what its panel, PDFs, quote links and emails show.

## Requirements

- Node 22
- Docker, for the local Supabase stack

## Getting started

```bash
npm install
cp .env.example .env.local   # fill in the values
npx supabase start
npx supabase db reset        # applies every migration, then the seed
npm run dev
```

## Checks

| Command | What it runs |
| --- | --- |
| `npm run typecheck` | TypeScript, no emit |
| `npm run lint` | ESLint |
| `npm test` | Unit tests (Vitest) |
| `npm run test:db` | Database and Row Level Security tests |
| `npm run test:e2e` | Browser tests (Playwright) |

`npm run test:db` and `npm run test:e2e` need the local Supabase stack running.
Both pin `http://127.0.0.1:54321` in code, with no environment override, so
neither can reach the hosted project no matter what `.env.local` says.

The end-to-end suite starts its own dev server on port 3100 and builds into
`.next-e2e`, so it runs alongside a development server on port 3000 rather than
fighting it for Next's per-directory dev lock.

## Companies and people

- **Companies are not signed up for.** Public sign-up is closed
  (`supabase/config.toml`). The operator creates each company and gets a link
  for its owner:

  ```bash
  node --env-file=.env.local scripts/create-company.mjs "Reformas Pons" marta@reformaspons.es
  ```

  Send that link to the owner yourself; whoever holds it can create their
  account. It lasts 14 days.
- **A company grows by invitation.** Its owner and admins invite from Equipo.
  The email carries a personal link; the person signs in with that address (or
  creates the account from the link) and joins with the role they were invited
  to. The link token is never shown to the person who invites -- see the top of
  `supabase/migrations/0022_team.sql` for why.
- **Roles.** `staff` works on clients, quotes and price books. `admin` also
  changes Ajustes and the team. The one `owner` is an admin nobody else can
  demote or remove.
- **More than one company.** Someone who works in several switches between them
  from the account menu; the choice is a cookie, checked against their
  memberships on every request.
- **Clients.** A company writes a client down with an email address. When a
  person with that address signs in, their account is linked to every company's
  record of them, and the portal shows each quote with the company that sent it.
  Signing in creates no client record on its own.

Sending email needs `RESEND_API_KEY` and `RESEND_FROM_EMAIL`. Without them, quotes
and invitations are created and the screen says the email did not go.

## Database

Migrations live in `supabase/migrations` and are applied in order. Never change
the schema through the Supabase dashboard: write a migration, apply it locally
with `npx supabase migration up`, and push it with `npx supabase db push`.

Row Level Security is the authorization layer, not a second line of defence
behind the application. Every business row carries a `company_id`, and the
policies give a person the rows of the companies they work in
(`member_company_ids()`, `supabase/migrations/0021_tenant_rls.sql`) and nothing
else. The service-role client bypasses all of it, so ESLint allows it in
`src/lib/supabase/admin.ts` and `src/lib/invitations/service.ts` only. Customers hold no policy on the base tables at all; they
read `security definer` views that name their columns explicitly, which is what
keeps internal notes and cost prices out of reach. A policy that returns a row
returns every column of it, so any new customer-facing read goes through a view.

## Documentation

The design spec and the implementation plans are deliberately not in this
repository. They are working documents for whoever is building the app, they
change faster than the code they describe, and a stale copy of one is worse
than no copy. They live on the author's machine under `docs/`, which
`.gitignore` keeps out.
