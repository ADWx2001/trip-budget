# TripFund

A single-organizer trip budget app: collect contributions, record shared and personal expenses, and settle
up exactly. Money is exact (`Decimal`, NUMERIC(14,2)); one ledger function is the single source of truth, and
the app checks that the sum of participant balances equals group cash.

Stack: Next.js (App Router) + TypeScript strict, Tailwind + shadcn/ui, Prisma 7 + Neon Postgres, Recharts,
exceljs / pdf-lib for reports, Vitest + Playwright.

## Features
Trips and participants, contribution tracking (partial/over payments, reversals), group and personal
expenses with refunds and corrections, dashboard with charts, settlement (preview, finalize, payments,
reopen), PDF / XLSX / CSV reports, audit log on every write.

## Run locally
1. `npm install` (also generates the Prisma client)
2. Copy `.env.example` to `.env` and fill the Neon **dev branch** strings (`DATABASE_URL` pooled, `DIRECT_URL` direct)
3. `npm run db:migrate`
4. Create the organizer: set `ORGANIZER_EMAIL`, `ORGANIZER_NAME`, `ORGANIZER_PASSWORD` in `.env`, then `npm run organizer:create`
5. `npm run dev`

## Scripts
`dev`, `build`, `lint`, `typecheck`, `test` (unit + integration; integration tests use the dev database and clean up after themselves),
`test:e2e` (Playwright; needs `E2E_EMAIL` / `E2E_PASSWORD`), `db:migrate`, `db:deploy`, `organizer:create`.

## Docs
- [`docs/ACCOUNTING_RULES.md`](docs/ACCOUNTING_RULES.md) - every money rule
- [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) - Neon + Vercel + GitHub
- [`docs/IMPLEMENTATION_PROGRESS.md`](docs/IMPLEMENTATION_PROGRESS.md) - phase reports and known gaps

## Security notes
Passwords are scrypt-hashed, sessions are opaque database sessions in an HTTP-only cookie, login is rate limited,
every query is scoped to the signed-in organizer, and report downloads re-check ownership. Receipts are optional
links, not uploaded files. Never commit `.env`.
