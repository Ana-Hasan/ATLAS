# Atlas

Atlas is a spec-driven property transaction orchestration platform for India. This repository contains the Next.js web app, Express API, and shared TypeScript workspace package.

## Run locally

Use Node.js `24.21.0` and pnpm `11.19.0`. From the repository root, copy the API and web example files to local environment files, then start PostgreSQL and both apps:

```powershell
Copy-Item apps/api/.env.example apps/api/.env
Copy-Item apps/web/.env.example apps/web/.env.local
docker compose up -d postgres
pnpm install
pnpm dev
```

Open `http://localhost:3000`. The API listens on port `4000`. Local API checks require PostgreSQL; set the `DATABASE_URL` in `apps/api/.env` to the local compose database. Configure the Clerk values using the Clerk dashboard and do not commit real keys.

Run either app individually from the repository root:

```powershell
pnpm --filter @atlas/api dev
pnpm --filter @atlas/web dev
```

## Authentication and admin setup

The web app uses Clerk email (with verification required) and Google sign-in. Set the Clerk secret and publishable keys in `apps/api/.env`, and set `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` in `apps/web/.env.local`. The API resolves the Atlas role from its local user row; Clerk token role claims are not used.

To promote an existing registered user to ADMIN, run this from PowerShell at the repository root. The API's `DATABASE_URL` must explicitly target the database to update (for local development it can be in `apps/api/.env`). The email is an argument to the CLI and is never written to structured logs.

```powershell
pnpm --filter @atlas/api promote-admin "user@example.com"
```

The command is idempotent, reports an unknown account without echoing the address, and is not exposed over HTTP. See [DEPLOY.md](DEPLOY.md) for production Clerk dashboard and deployment setup.

## Quality commands

```powershell
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

## Folder map

- `apps/api`: Express API, environment validation, authentication and role middleware, profile/registration routes, CLI operations, and tests.
- `apps/web`: Next.js App Router status page and Clerk sign-in, registration, and profile screens.
- `packages/shared`: shared consent-version constant and role types.
- `docs`: frozen product, API, state-machine, data, and build specifications.
- `.github/workflows/ci.yml`: pull request and main branch checks.
- `DEPLOY.md`: ordered Railway and Vercel deployment checklist.
