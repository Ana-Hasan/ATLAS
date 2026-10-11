# Atlas Specification Changelog

This changelog tracks contract versions, not implementation releases.

## 2.0.0 — 2026-10-11

- Defined the only consent version accepted for new registrations as `consent-2026-10-v1`; the OpenAPI role response already includes `BROKER`, so no response enum widening is needed. The new fixed request value rejects values previously allowed by the unconstrained string schema, which changes accepted request behavior and is breaking under the versioning policy.
- Clarified that registration requires a verified Clerk identity without a local user or role, and that a provision match returns BROKER.
- Added `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` to the named Clerk environment contract; it is public configuration, not a secret.

## 1.0.2 — 2026-10-08

- Added `MIGRATION_DATABASE_URL` for a separate Prisma migration connection, with fallback to `DATABASE_URL`.
- Added `ALLOW_UNSAFE_SEED` as an explicit seed/reset safety override.

## 1.0.1 — 2026-10-08

- Added `NEXT_PUBLIC_API_BASE_URL` to the environment variable contract for the frontend's API origin.
- Clarified that this public URL is frontend configuration, not a server secret.

## 1.0.0 — 2026-10-05

- Initial specification for property passports, transaction state machine, document vault, permissions, notifications, and API.
- Defined canonical stages, optional loan branch, terminal states, and transition IDs T-01 through T-13.
- Added database-level active-transaction uniqueness, append-only events, persisted notification and idempotency records.
- Added versioned API base `/api/v1`, shared error envelope, role/row-level access, upload constraints, privacy rules, and non-functional targets.
- Defined Node.js 24 LTS pin and operational probe schemas in DECISIONS.md.

## Versioning policy

Use semantic versions. A major version is required for a breaking contract change: removing or renaming a field/path/enum/role/transition/error; changing requiredness or meaning; changing authorization, visibility, transition preconditions, notification recipients, or error semantics incompatibly; or changing an existing response shape incompatibly. A minor version adds backward-compatible optional capabilities. A patch version clarifies wording or fixes documentation without changing behavior.
