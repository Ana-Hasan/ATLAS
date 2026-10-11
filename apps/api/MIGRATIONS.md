# Database setup and migrations

Chunk 2 uses Prisma ORM 7.10.0. The API runtime connects with `DATABASE_URL`. Prisma commands use `MIGRATION_DATABASE_URL` when it is non-empty and otherwise fall back to `DATABASE_URL`. Prefer a separate migration-owner URL and least-privilege runtime URL in hosted environments.

## Local development

From the repository root:

```powershell
docker compose up -d postgres
Copy-Item apps/api/.env.example apps/api/.env
pnpm install
pnpm --filter @atlas/api db:generate
pnpm --filter @atlas/api db:migrate:deploy
pnpm --filter @atlas/api db:seed
pnpm --filter @atlas/api test:db
```

The example URLs match the Compose service published on `localhost:5432`. Keep `.env` local. `db:seed` is idempotent and loads only synthetic fixture records. `db:reset` truncates the local/test database and reapplies the same seed; it is destructive. Both commands refuse `NODE_ENV=production` and any non-local `DATABASE_URL` unless `ALLOW_UNSAFE_SEED=true` is explicitly set. That variable bypasses both safeguards; use it only as a deliberate break-glass action.

The reset path temporarily disables the two `events` mutation triggers inside a transaction, truncates the fixture database without `CASCADE`, restores the triggers, and inserts events through ordinary Prisma `INSERT`s. The reset command requires a database owner because it changes trigger state.

## Creating and reviewing migrations

1. Change `prisma/schema.prisma` only for a spec-approved schema change.
2. Start a local PostgreSQL database and ensure `MIGRATION_DATABASE_URL` (or its `DATABASE_URL` fallback) points to it.
3. Create a migration without applying it: `pnpm --filter @atlas/api db:migration:create --name <descriptive_name>` (or invoke `prisma migrate dev --create-only --name <descriptive_name>` from `apps/api`).
4. Review the generated SQL. Prisma does not represent the approved partial unique indexes, CHECK constraints, append-only event triggers, and grants; preserve/add those by hand where needed and keep the Prisma schema's modeled fields, relations, indexes, and unique constraints aligned.
5. Apply locally with `pnpm --filter @atlas/api db:migrate:dev`, regenerate the client, and run lint, typecheck, API tests, and real-Postgres tests.
6. In a release, apply with `pnpm --filter @atlas/api db:migrate:deploy`. Never run `migrate dev` in production. CI also applies `migrate deploy` to its fresh PostgreSQL service before database tests.

The migrations use explicit `ON DELETE RESTRICT` and `ON UPDATE RESTRICT` foreign keys. No cascade or API hard-delete path is provided. The event trigger rejects UPDATE, DELETE, and TRUNCATE. Apply `prisma/grants.sql` as the table owner after creating the `atlas_app` role; it revokes direct table privileges from PUBLIC and the app role, then grants only SELECT and INSERT on `events`.

When a hosting tier uses the same database owner for migration and runtime connections, grants cannot prevent that owner from changing the table or dropping its trigger. In that setup, the trigger and grants are defense in depth, not an absolute append-only guarantee. Use separate migration and app roles where the provider permits it.

## Backup restoration and rollback

Database schema rollback is roll-forward only. Do not reverse an applied migration or delete migration history. Fix a faulty deployment with a new backward-compatible migration, following expand/contract and keeping old and new application versions compatible during rollout.

For recovery, pause writes, restore the database backup to the recovery target with the provider's supported restore procedure (for a custom-format PostgreSQL dump, for example, `pg_restore --dbname="$DATABASE_URL" backup.dump`), restore the matching private object-storage backup, and validate row counts, foreign keys, migration history, and document object keys/checksums before resuming traffic. Meet the documented NFR-04/NFR-05 recovery targets. The seed's storage keys are placeholders; no object files are created by seeding.
