# Atlas

Atlas is a spec-driven property transaction coordination platform for India. It connects buyers, sellers, optional brokers, and administrators around a shared property and transaction record. Atlas does not own property or hold money; payment is simulated in the current product scope.

This repository contains the web app, API, shared types, database schema, and product/API specifications. The current implementation includes operational status checks, authentication and local role resolution, registration, user profile, and the database foundation. Later transaction and document workflows are defined in the specs and build plan.

## Project at a glance

| Area | Technology | Local address |
| --- | --- | --- |
| Web app | Next.js App Router, React, Clerk | `http://localhost:3000` |
| API | Express, TypeScript, Clerk verification | `http://localhost:4000` |
| Database | PostgreSQL, Prisma | `localhost:5432` |
| Shared contracts | TypeScript workspace package | `packages/shared` |

The API base path is `/api/v1`. Health and readiness checks are unversioned.

## Requirements

- Windows with PowerShell (commands below are written for PowerShell)
- Node.js `24.21.0` (the supported major is Node 24)
- pnpm `11.19.0`
- Docker Desktop with Docker Compose
- A Clerk development application for sign-in and registration

## Run locally

Run commands from the repository root. Start PostgreSQL and install workspace dependencies:

```powershell
docker compose up -d postgres
pnpm install
```

Create local environment files only if they do not already exist. This keeps existing local credentials intact:

```powershell
if (-not (Test-Path .\apps\api\.env)) { Copy-Item .\apps\api\.env.example .\apps\api\.env }
if (-not (Test-Path .\apps\web\.env.local)) { Copy-Item .\apps\web\.env.example .\apps\web\.env.local }
```

Open the files in Notepad:

```powershell
notepad .\apps\web\.env.local
notepad .\apps\api\.env
```

Set the following values from the **same Clerk development instance**:

| File | Variable | Value |
| --- | --- | --- |
| `apps/web/.env.local` | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk publishable key (`pk_test_…`) |
| `apps/web/.env.local` | `NEXT_PUBLIC_API_BASE_URL` | `http://localhost:4000` |
| `apps/api/.env` | `CLERK_SECRET_KEY` | Clerk secret key (`sk_test_…`) |
| `apps/api/.env` | `CLERK_PUBLISHABLE_KEY` | The same instance’s publishable key |
| `apps/api/.env` | `CLERK_ISSUER_URL` | Exact Clerk Frontend API URL / token issuer, with no trailing slash |

In Clerk, enable email and Google sign-in, require email verification, and leave phone/SMS disabled. Allow `http://localhost:3000` for local development. Registration requires a verified primary email.

Start the API and web app together:

```powershell
pnpm dev
```

Open `http://localhost:3000`. If you change environment variables, stop the running process with **Ctrl+C** and restart it so Next.js and the API load the new values.

You can also run each service in a separate PowerShell window from the repository root:

```powershell
pnpm --filter @atlas/api dev
```

```powershell
pnpm --filter @atlas/web dev
```

The API uses `DATABASE_URL` from `apps/api/.env`. The example targets the local Compose database. Do not replace it with a production database for local seed or reset work.

## Authentication and roles

Clerk verifies the sign-in identity. Atlas stores its own user and role in PostgreSQL and reads the role from that local row on authenticated API requests. Token role claims and browser-selected roles do not grant Atlas permissions.

The first registration screen lets a verified user request BUYER or SELLER and accept the displayed consent version. An email matching an unclaimed broker provision can result in a BROKER account. The profile page displays the API’s `/me` response. ADMIN is granted through the local promotion CLI, not public registration.

Keep credentials in ignored local environment files. Never commit `apps/api/.env`, `apps/web/.env.local`, or real key values. Variables prefixed with `NEXT_PUBLIC_` are browser-visible; never put secrets in them.

## API endpoints currently implemented

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Liveness check |
| GET | `/ready` | Database readiness check |
| POST | `/api/v1/auth/register` | Create or resolve the signed-in user’s local account |
| GET | `/api/v1/me` | Read the current user’s local profile |

See [`docs/openapi.yaml`](docs/openapi.yaml) for schemas and error envelopes. The implemented route list is intentionally smaller than the full future product contract.

## Database workflow

Prisma schema and migrations are in `apps/api/prisma/`.

```powershell
pnpm --filter @atlas/api db:generate
pnpm --filter @atlas/api db:migrate:deploy
```

Load deterministic synthetic fixtures into a local database:

```powershell
pnpm --filter @atlas/api db:seed
```

`db:seed` is idempotent. `db:reset` is destructive: it clears application data and reseeds. Both commands guard against production and non-local database targets unless the explicit break-glass variable `ALLOW_UNSAFE_SEED=true` is set. Do not enable that override casually.

For new development migrations, use:

```powershell
pnpm --filter @atlas/api db:migrate:dev
```

See [`apps/api/MIGRATIONS.md`](apps/api/MIGRATIONS.md) for migration workflow and rollback constraints. `MIGRATION_DATABASE_URL` can specify a migration-only connection; if empty, migrations use `DATABASE_URL`.

## Promote an existing user to ADMIN

From the repository root in PowerShell, with the intended database configured as `DATABASE_URL` in `apps/api/.env`, run:

```powershell
pnpm --filter @atlas/api promote-admin "user@example.com"
```

The user must already have a local account. The command is idempotent, reports an unknown address without echoing it, and is not an HTTP endpoint. Use a test account first.

## Quality checks

Run these from the repository root. Database tests require the local PostgreSQL service and a valid `DATABASE_URL`:

```powershell
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

The shared package builds from one TypeScript source. Its JavaScript and declaration files are generated under the ignored `packages/shared/dist/` directory before typechecking, testing, or building the apps.

Run only the database tests with:

```powershell
pnpm --filter @atlas/api test:db
```

## Repository map

```text
apps/
  api/                 Express API, Prisma schema/migrations, seed, CLI, tests
  web/                 Next.js status, sign-in, registration, and profile screens
packages/
  shared/              Shared consent version and role definitions
docs/                  Product, API, data, state-machine, and build specifications
docker-compose.yml     Local PostgreSQL service
DEPLOY.md              Railway, Vercel, and Clerk setup checklist
```

Key references:

- [`docs/SPEC.md`](docs/SPEC.md) — product requirements, security rules, and acceptance criteria
- [`docs/openapi.yaml`](docs/openapi.yaml) — API contract
- [`docs/DECISIONS.md`](docs/DECISIONS.md) — recorded product and implementation decisions
- [`docs/BUILD_PLAN.md`](docs/BUILD_PLAN.md) — implementation chunks
- [`DEPLOY.md`](DEPLOY.md) — deployment steps and Clerk configuration

## Deployment

The documented deployment target is Railway for the API/PostgreSQL and Vercel for the web app. Configure production secrets in the hosting providers, use production Clerk and Google OAuth credentials, and set the API CORS allowlist to the exact deployed web origin.

Before production, the registration consent wording requires legal review for DPDP compliance. Follow [`DEPLOY.md`](DEPLOY.md) for the complete checklist.
