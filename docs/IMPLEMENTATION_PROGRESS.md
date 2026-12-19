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
---

## Phases 2-4: Trips, participants, collections, expenses - complete

**Created**
- Finance core (pure, no I/O): `src/lib/finance/{money,ledger,format}.ts`. `computeLedger()` is the only place
  money is added up; every page reads it through `loadLedger()` in `src/lib/services/core.ts`.
- Services (ownership check + DB transaction + audit log each): `src/lib/services/{trips,participants,collections,expenses}.ts`.
- Server actions + forms + pages for trips (list/new/overview/settings+status), participants (list/detail),
  collections (record/reverse/filter), expenses (add/edit/refund/reverse/filter, categories).
- shadcn/ui (base-nova style, Base UI primitives) plus a native `<select>` wrapper.
- Tests: `tests/unit/ledger.test.ts`, `tests/integration/finance.test.ts` (real dev DB), `tests/e2e/money-flow.spec.ts`.

**Behaviour worth knowing**
- Overpayments, group-fund expenses above available cash, contribution changes and roster changes
  (after money has moved) return a confirmation panel with a before/after preview; nothing is saved until confirmed.
- Every create takes an idempotency key (unique per trip); retries and concurrent duplicates return the original row.
- Refunds are their own `FinancialAdjustment` rows, capped at the remaining refundable amount, in one transaction.
- Reversals keep the row, record a reason and drop it from totals. A reversed expense also drops its refunds.
- Participants with confirmed money cannot be deactivated. COMPLETED/ARCHIVED trips reject all financial writes.
- Dates: entered wall-clock is stored as UTC and displayed as UTC (no timezone shifts between devices).
- Receipt "attachment" is an optional receipt link (URL), not a file upload; file storage is not in the stack.

**Verified (actually run)**: `tsc` clean, `eslint` clean, `prisma validate` OK, `next build` OK,
Vitest 45/45 (21 ledger/money unit tests incl. the spec's four-person example; integration tests for
partial/over/duplicate/concurrent payments, reversals, personal credit, refunds, locks, roster changes,
cross-organizer access, audit logs), Playwright 6/6 on desktop and mobile viewports (installed Chrome).
Manual browser pass (Chrome): login, trip creation with validation, 4 participants, partial/over payments and
reversal with reason, filters, personal and group expenses, over-refund refusal, refund, expense edit with history,
contribution-change preview, 404s for unknown ids, no horizontal overflow at 390px on any page.
The spec example reproduces in the UI: +15,000 / 0 / +5,000 / 0 with group cash 20,000, "Balanced".

**Bugs found by testing and fixed**: `<select>` lost its value after a server round-trip (broke "Record anyway");
refund form labels pointed at the wrong input; Windows blocks port 3200 (e2e uses 3100).

**Known gaps / next**
- Dashboard is a numbers-only overview; charts and recent activity are Phase 5. Settlement engine, transfers
  and finalization are Phase 6; reports/exports and deployment are Phase 7.
- The locked-trip UI was verified by integration tests, not in the browser. Cross-organizer access is covered
  by integration tests; the browser only checked unknown ids. CSRF review still pending (Server Actions provide
  Origin checks by default).
- `sslmode=require` warning from `pg`: set `sslmode=verify-full` in the Neon URLs.
- E2E needs `E2E_EMAIL`/`E2E_PASSWORD` for a dev organizer and leaves its test trips in the dev database.

## Phase 5 - Dashboard (done)
- `src/lib/finance/dashboard.ts` (category totals from effective, post-refund amounts; clamped percent), `src/lib/services/dashboard.ts`
  (loads ledger + settlement plan + recent activity), `src/components/dashboard-charts.tsx` (Recharts; numbers only draw geometry,
  every label/tooltip is the server-formatted exact string), dashboard page replaces the old overview.
- Shows: collection progress, budget utilization, group cash, reconciliation, owed-to / owed-by (settlement balance), category donut + list,
  money overview bars, recent transactions (payments, expenses, refunds; reversed struck through), outstanding payments, participant payment status.
- No DB changes.

## Phase 6 - Settlement (done)
- Engine `src/lib/finance/settlement.ts` (pure): per-participant net, greedy deterministic transfers, the group cash pot as a null endpoint
  (pot pays surplus creditors; debtors pay shortfall into the pot), progress tracking, preview fingerprint.
- Service `src/lib/services/settlement.ts`: start (DRAFT) -> refresh preview (PREVIEW, stores fingerprint) -> finalize (SERIALIZABLE tx: recompute,
  reconciliation check, fingerprint check, atomic claim, snapshot rows + rulesSnapshot, trip -> COMPLETED) -> payments (idempotent, validated,
  auto SETTLED) ; reopen only with a reason and only before any settlement payment (snapshot copied to audit log, trip back to ACTIVE).
- UI: `/trips/[tripId]/settlement` (preview, reconciliation banner, finalize with review checkbox, transfer cards with pay forms, progress, history/audit).
- No schema change (tables from the initial migration).

**Verified (actually run)**: `tsc`, `eslint`, `next build` clean; Vitest 68/68 (14 settlement unit tests incl. spec example, shortfall, overpayment,
rounding, 300 randomized trips checking transfers reproduce balances and pot outflow = group cash; 9 settlement integration tests: lifecycle,
debtor/shortfall, forced reconciliation failure rolls back, stale preview refused, concurrent finalize = exactly one, reopen rules, authorization).
Browser (Chrome, dev DB): dashboard charts and figures; start -> preview -> finalize refused without the review tick -> finalized (trip COMPLETED,
figures 36,000 / 24,000) -> recorded a 6,000 payment (pot 18,000, 25%, Nimal SETTLED).

**Known gaps**: Playwright scenarios for settlement are not written yet (covered by integration tests + manual browser pass); settlement payments
are not yet shown on the participant detail page; main/preview Neon branches still need the migration at deploy time.

## Phase 7 - Reports, README, deployment prep (done, deployment itself pending)
- One format-neutral report model (`src/lib/reports/model.ts`, `build.ts`) rendered to CSV, XLSX (exceljs) and PDF (pdf-lib), served by
  `GET /api/trips/[tripId]/report?format=pdf|xlsx|csv` (401 signed out, 404 for other organizers' trips, 400 bad format, `no-store`).
  Sections: summary, participants, expenses by category, contributions, expenses, settlement (final snapshot + payments, or live preview).
- Text cells are neutralised against spreadsheet formula injection; money cells stay exact decimal strings (numeric cells in XLSX).
- PDF uses the standard Helvetica font, so characters outside Latin-1 (e.g. Sinhala) print as "?"; CSV and XLSX keep them.
- Dashboard has download links. README rewritten; DEPLOYMENT.md has a production checklist.

**Verified**: unit tests for CSV escaping, injection guard, XLSX numeric cells, PDF validity and pagination; in the browser all three formats
return 200 with correct types, CSV figures match the dashboard, bad format 400, unknown trip 404, unauthenticated 401.
**Not done**: Vercel project creation and production deploy; migration of Neon `main`/`preview` branches (both need your go-ahead).
