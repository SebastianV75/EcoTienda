# AGENTS.md

Guide for agents and people who change EcoTienda. The product, the stack and the local setup are in [README.md](README.md); Supabase in [docs/supabase-setup.md](docs/supabase-setup.md); workers, invitations and roles in [docs/user-management.md](docs/user-management.md). Do not repeat them here.

EcoTienda is in production with real people and data, and this repository is public.

- Never connect to the remote Supabase project or to production, not even to read, unless you are asked to.
- Never commit names, documents, screenshots or data of the client or their customers. Use invented data.

## Map

The main flow is agenda → visita → cotización → venta → descargables. `trabajos.current_stage` says where a job is, and `trabajo_agenda_stage`, `trabajo_visita_stage`, `trabajo_quotation_stage` and `trabajo_sale_stage` hold the data of the first four.

- `src/app/`: routes. `admin/` is the office (`admin/visits/[trabajoId]` is also where the technician fills in the visit), `technician/` the technician's home, `firma/[token]` the public signing page, `api/` the PDFs and files.
- `src/features/<area>/`: the code of each area. `actions.ts` and `*-actions.ts` are Server Actions, `data.ts` reads, `*rules.ts` holds the business rules as functions without Supabase or Next.js. The stages and visits are in `trabajos`, the PDFs in `documents` and `quotations`.
- `src/lib/supabase/`: `server.ts` acts as the signed-in user, so RLS applies. `admin.ts` uses the service role key and skips RLS: server only, after checking the role. The public signing link has no session: there the token, its state and its expiry are the check.
- `src/lib/business-date.ts`: the business day (`America/Chihuahua`). Use it for "today" instead of the server's date. `appointment_at` stores the local time as if it were UTC, on purpose: format it with `timeZone: "UTC"`.
- `openspec/` and the plans in `docs/` are history. When they disagree with the code, the code is right.

## Commands

- `pnpm lint`, `pnpm typecheck`, `pnpm build`. None of them needs a `.env` file.
- `pnpm test`: all the tests. One file: `node --import ./tests/register-path-aliases.mjs --test tests/<name>.test.mjs`.
- `scripts/verify.sh test`: the tests with a temporary PostgreSQL, so none is skipped.
- `scripts/verify.sh up`, `walk` and `down`: the real app with a local Supabase and invented people, walked in a browser as technician and office. Before a PR that touches a screen, a flow, a permission or SQL, follow [the verify-ecotienda skill](.claude/skills/verify-ecotienda/SKILL.md).

CI runs lint, types, tests and build on every PR to `dev` and `main`, with a PostgreSQL service so that no test is skipped.

## Where a test goes

`tests/`, with `node:test`.

- A business rule: put it in a function without Supabase or Next.js and test that function.
- A Server Action, route or page: `tests/path-alias-loader.mjs` replaces the session, the Supabase client and some of Next.js with `tests/stubs/`.
- RLS, triggers and SQL functions: a `*.db.test.mjs` file, which runs the real SQL of the repo on a local PostgreSQL. Without `TEST_DATABASE_URL` these files are **skipped and the run still passes**, so set it when you touch SQL. The command to start the server is at the top of `tests/technician-permissions.db.test.mjs`.

## Database and migrations

- `docs/sql/create-*.sql` is the base schema and `supabase/migrations/` what came after. To build an empty database, use `node scripts/verify/schema.mjs`, which prints the SQL in the order that works: the files do not run in alphabetical order. A file of `docs/sql/` that a new database needs is added there.
- Migrations are applied by hand to production, never by a deploy or a merge. Do not edit an existing one: add `supabase/migrations/<YYYYMMDDHHMMSS>_<name>.sql` with a new version.
- A migration that changes permissions or rules comes with its `docs/sql/rollback-<name>.sql` and a `*.db.test.mjs`. The PR says in which order to apply it and whether the code of `main` keeps working with it.
- New tables need RLS. Policies use `(select app_private.current_worker_role())`, never the JWT claim alone.

## Roles and permissions

`admin`, `administrative` (office) and `technician`. A person has a role only if their `workers` row is active, is linked to their account and has the same role as `app_metadata.role`. Otherwise they have no access.

- Each page, Server Action and route of the panel checks the role on its own: `requireRole([...])`, `requireUser()` when every role may enter, or `getCurrentUser()` in the routes that answer 401 or 403. `middleware.ts` only refreshes the session; it protects nothing.
- Hiding a button is not a permission. What a role cannot write is also blocked in the database. Reads are wider: RLS lets a technician read jobs, quotations and sales that the pages do not show.
- Only `admin` manages workers and company data. Technicians write only the visits assigned to them: `loadAuthorizedVisitWork` checks it in the pages, `assertVisitActionAccess` in the actions that save the visit and `20261222090000_restrict_technician_writes.sql` in RLS. `complete_technical_visit` is `security definer` and skips RLS, so it checks the assignment itself: keep that check.

## Git and PRs

- Branch from `dev` and open the PR to `dev`. `main` is production: only Sebastian merges there.
- Conventional commits (`feat:`, `fix:`, `docs:`...). Commits, PRs and issues in English, without attribution to assistants. The text of the app is in Spanish.
- The PR says what changes, why, how it was tested and what is missing. Report bugs you find outside your task instead of fixing them there.
