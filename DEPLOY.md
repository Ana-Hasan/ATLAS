# Deployment Checklist

Deploy the API on Railway and the web app on Vercel. Do not deploy from CI. Complete the steps in order so the API CORS allowlist contains the final Vercel production origin.

## 1. Create the Railway project and PostgreSQL

1. Create a Railway project from the Atlas GitHub repository.
2. Add the Railway PostgreSQL plugin to the project.
3. Confirm the plugin provides a private connection URL. Map that URL to `DATABASE_URL` on the API service in the next section.

## 2. Create the Railway API service

1. Add a service from the same repository.
2. Set the service root directory to the repository root: `.`. The pnpm workspace and `pnpm-lock.yaml` live there.
3. Set the install command to `pnpm install --frozen-lockfile`.
4. Set the build command to `pnpm --filter @atlas/api build`.
5. Set the start command to `pnpm --filter @atlas/api start`.
6. Set the health check path to `/health`.
7. Set the API service variables by name. Use Railway's Postgres connection value for `DATABASE_URL`; use secret values for credentials. Do not paste secrets into this file or source control.

   - `NODE_ENV`
   - `PORT`
   - `DATABASE_URL`
   - `CLERK_SECRET_KEY`
   - `CLERK_PUBLISHABLE_KEY`
   - `CLERK_ISSUER_URL`
   - `OBJECT_STORAGE_ENDPOINT`
   - `OBJECT_STORAGE_REGION`
   - `OBJECT_STORAGE_BUCKET`
   - `OBJECT_STORAGE_ACCESS_KEY_ID`
   - `OBJECT_STORAGE_SECRET_ACCESS_KEY`
   - `CORS_ALLOWED_ORIGINS`
   - `RATE_LIMIT_REDIS_URL`
   - `LOG_LEVEL`
   - `APP_BASE_URL`

   All listed values must be present and valid for the API process to start. For the initial deployment, set `CORS_ALLOWED_ORIGINS` to any temporary exact HTTPS origin; step 4 replaces it with the Vercel production URL. Chunk 1 does not connect Clerk, object storage, or Redis. The rate limiter uses its in-process store. The `RATE_LIMIT_REDIS_URL` is reserved for a later distributed store; configure a syntactically valid Redis URL if required by validation, but no Redis service is needed for this chunk.
8. Deploy the service and wait for `/health` to pass. The API process uses the Railway-provided `PORT`.

## 3. Create the Vercel web project

1. Import the same GitHub repository as a new Vercel project.
2. Set Root Directory to `apps/web` and select the Next.js framework preset.
3. Use the default pnpm install and Next.js build commands detected by Vercel. If commands are requested explicitly, use `pnpm install --frozen-lockfile` at the workspace root and `pnpm --filter @atlas/web build` for the build.
4. Add `NEXT_PUBLIC_API_BASE_URL` to the Vercel Production environment. Set it to the Railway API's public origin, without a trailing slash or `/api/v1` suffix, because `/health` and `/ready` are unversioned.
5. Add `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` to the Vercel Production environment. Set it to the public publishable key for the production Clerk instance; configure no secret key in browser-exposed variables.
6. Deploy the project and record its production HTTPS origin, for example `https://atlas.example.com`.

## Clerk dashboard setup

1. Enable email and Google sign-in. Require email verification and keep phone/SMS sign-in disabled.
2. Create production Google OAuth client credentials in Google Cloud. In Clerk, configure those credentials for the Google connection and add the Clerk-provided callback URL to the Google OAuth client's authorized redirect URIs.
3. In Clerk's allowed redirect/origin configuration, allow local development at `http://localhost:3000` and the exact Vercel production domain (for example `https://atlas.example.com`). Include any Vercel preview domain only if it is intentionally used for authentication.
4. Set the Clerk production secret and publishable key on Railway as `CLERK_SECRET_KEY` and `CLERK_PUBLISHABLE_KEY`, and set `CLERK_ISSUER_URL` to the exact issuer URL for that Clerk production instance. Set the matching public publishable key on Vercel as `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`. Configure values in the deployment provider; never put them in source control.

## Before production

- The consent-screen wording is a clearly marked placeholder and requires legal review for DPDP compliance before production. Do not present the placeholder as legal advice or a legal claim.
- Complete the Clerk sign-in smoke test below against the production Clerk instance before opening registration to users.

## Clerk smoke test

1. Open the Vercel domain and use **Create account**. Verify both the required email-verification flow and Google sign-in complete successfully and return to `/register`.
2. On `/register`, choose BUYER or SELLER, accept the visibly marked placeholder consent version, and continue. Confirm the API creates exactly one local account and the browser does not choose the resulting role.
3. Confirm `/me` displays the name and role returned by the API. For a provisioned broker test account, verify the response also includes its Broker ID.
4. Confirm an unregistered signed-in test identity is redirected to `/register` from `/me`, and that protected API calls fail with `UNAUTHENTICATED` until registration completes.
5. From a PowerShell prompt at the repository root, with `DATABASE_URL` set to the intended database, run `pnpm --filter @atlas/api promote-admin "user@example.com"` only for an existing test account. Confirm `/me` reflects the ADMIN role and that the command output contains no email address.

## 4. Set the API CORS allowlist

1. Return to the Railway API service variables.
2. Set `CORS_ALLOWED_ORIGINS` to the exact Vercel production origin, including scheme and host and with no path or trailing slash. For example: `https://atlas.example.com`.
3. If a separate Vercel preview origin must call the production API, add that exact HTTPS origin as a comma-separated entry. Do not use `*`.
4. Set `APP_BASE_URL` to the Vercel production origin.
5. Redeploy the API so the new allowlist is active.

## 5. Verify the deployment

1. Open `https://<railway-api-host>/health`. Confirm HTTP 200 and JSON fields `status`, `version`, and `uptime_seconds`.
2. Open `https://<railway-api-host>/ready`. Confirm HTTP 200 and `checks.database=reachable`; `checks.storage` is `not_configured` in Chunk 1.
3. Open the Vercel production URL. Confirm the status page loads and reports the API and database checks as operational.
4. Confirm browser requests go to the Railway host from `NEXT_PUBLIC_API_BASE_URL` and receive `X-Request-Id`.
5. In browser developer tools, verify that an unlisted origin does not receive `Access-Control-Allow-Origin`.
6. Confirm GitHub Actions passed lint, typecheck, test, and build. CI does not deploy either service.

## Rollback

- **Railway:** Open the API service deployment history, select the last healthy deployment, and use Railway's rollback/redeploy action. Keep the previous healthy deployment available until `/health` and `/ready` pass after the rollback.
- **Vercel:** Open the project's Deployments, select the last healthy production deployment, and promote it to Production. Verify the status page and API checks again.

Chunk 1 has no database migrations. Later chunks must use backward-compatible expand/contract migrations and document any database rollback constraints before release.
