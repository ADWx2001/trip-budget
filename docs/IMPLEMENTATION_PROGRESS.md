# Implementation Progress

## Phase 1: Foundation - complete

**Created**: Next.js 16 app (App Router, strict TS, Tailwind 4); `prisma/schema.prisma` (all required
models + `Session`, `LoginAttempt`); `prisma.config.ts`; `src/lib/db.ts` (lazy pooled client);
`src/lib/auth/{password,session,rate-limit}.ts`; login page/action; `src/proxy.ts`; app shell with
sidebar/mobile nav; `/trips`, `/settings` stubs; `scripts/create-organizer.ts`; vitest config + test;
`docs/*`; `.env.example`.

**Decisions**: Prisma 7.10.1 + `@prisma/adapter-pg` (the `prisma` npm `latest` tag is an 8.0 RC, so
7.10.1 is pinned). `cacheComponents` disabled (see `next.config.ts`). Passwords: scrypt (N=2^17).
Sessions: opaque token, SHA-256 hash stored in DB, HTTP-only cookie. Login rate limit stored in Postgres.
shadcn/ui is not initialised yet; the shell uses plain Tailwind and will adopt shadcn in Phase 2.

**Verified (actually run)**: `prisma validate` OK, `prisma generate` OK, `tsc --noEmit` clean,
`eslint` clean, `vitest run` 3/3 passing, `next build` succeeds.

**Neon**: project `tripfund` (id `gentle-poetry-29053733`, aws-ap-southeast-1, Postgres 18) with branches
`main` (production), `dev` (local `.env`) and `preview` (Vercel previews). Migration `init` applied to `dev`
(tables, enums, indexes, CHECK constraints for positive amounts, payer/source, reversal and adjustment
consistency, and one open settlement per trip). It is NOT yet applied to `main` or `preview`.

**Also verified**: integration tests against the dev branch pass (6/6 total with unit tests): rate-limit
lockout, unique email, hash verify, and the DB rejecting a zero contribution. Route guard checked on a
running dev server: `/trips` and `/settings` redirect to `/login` without a session; `/login` returns 200.

**Browser login verified** (Chrome, local dev server): unauthenticated /trips redirects to /login; wrong password shows the generic error; correct credentials land on /trips; Sign out returns to /login and /trips is blocked again.

**Not done / known issues**
- Dev overlay shows a hydration warning on /login (attributes on <html>, likely a browser extension); not reproduced as an app bug yet.
- pg warns that sslmode=require is treated as erify-full; set sslmode=verify-full explicitly in the URLs.
- Migration still to be applied to `main`/`preview` at deploy time (`npm run db:deploy`).
- The dev organizer is `organizer@tripfund.local` (throwaway); create a real one before deploying.
- shadcn/ui, Playwright config and a CSRF review remain.
- The Neon project password was printed in a terminal session during creation; rotate the `neondb_owner`
  password before production use.