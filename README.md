# EcoTienda

Internal operations platform for EcoTienda, a real client. Field technicians use it from a phone; the office works from an admin area.

**Live:** https://gestion.ecotienda.mx

**Status:** in active development. The main flow is complete: agenda → technical visit → quotation → sale → downloadable documents. Lint, types, tests and build run on every pull request to `dev` and `main`.

## What it does

- **Agenda and technical visits.** Assign visits to technicians, with contact details, postal-code geolocation and a visit map.
- **Quotations and sales.** Build a quotation from catalog items, then turn it into a sale.
- **Downloadable documents.** Server-side PDF generation for CFE reports, contracts, single-line diagrams and client-location sheets, with a signing flow.
- **Workers and access.** Admin, office and technician roles, email invitations, and role-aware routes and policies.

## Stack

| Layer | Decision |
|---|---|
| App framework | Next.js 16 (App Router), React 19 |
| Language | TypeScript |
| UI | Tailwind CSS 4 |
| Database | PostgreSQL via Supabase |
| Auth | Supabase Auth |
| Storage | Supabase Storage |
| Maps | Google Maps API |
| Hosting | Cloudflare Workers via OpenNext |

## Team ownership

| Area | Owner |
|---|---|
| Downloadable documents, database, auth and roles | Sebas |
| Quotations | Darian |
| Technical visits | Shared |

## Local setup

1. Install dependencies (Node.js 22.19 or newer):

   ```bash
   pnpm install
   ```

2. Create the local environment file:

   ```bash
   cp .env.example .env.local
   ```

3. Fill the Supabase keys in `.env.local`. The service role key is server-only and must never reach browser code:

   ```env
   NEXT_PUBLIC_SUPABASE_URL=
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
   ```

4. Start the dev server and open `http://localhost:3000`:

   ```bash
   pnpm dev
   ```

## Scripts

```bash
pnpm dev          # development server
pnpm lint         # ESLint
pnpm typecheck    # route types and TypeScript
pnpm test         # automated tests (node:test)
pnpm build        # production build
pnpm preview      # OpenNext preview on Cloudflare
pnpm deploy       # deploy to Cloudflare
```

`pnpm test` skips the database tests (permissions, triggers and SQL functions) unless `TEST_DATABASE_URL` points to a local PostgreSQL. They need `psql`; any other server is refused:

```bash
docker run -d --rm -e POSTGRES_PASSWORD=x -p 127.0.0.1:54997:5432 postgres:16-alpine
TEST_DATABASE_URL=postgresql://postgres:x@127.0.0.1:54997/postgres pnpm test
```

To check a change in the real app, `scripts/verify.sh up` starts it with a local Supabase and invented people, `scripts/verify.sh walk` goes through the main flow in a browser and `scripts/verify.sh down` stops it. It needs Docker or Podman. The steps are in [the verify-ecotienda skill](.claude/skills/verify-ecotienda/SKILL.md).

## Documentation

- `AGENTS.md` — code map, tests, migrations, permissions and pull requests
- `docs/development-plan.md` — phases, ownership and stack decisions
- `docs/quality-improvement-plan.md` — audit and reliability plan
- `docs/pdf-generation-guide.md` — server-side PDF pipeline
- `docs/supabase-setup.md` — database and auth setup
- `docs/user-management.md` — workers, invitations and roles
