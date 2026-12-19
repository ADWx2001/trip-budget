# Deployment (Neon + Vercel + GitHub)

## Connection strings
- `DATABASE_URL` - Neon **pooled** string (host has `-pooler`). Used by the running app.
- `DIRECT_URL` - Neon **direct** string. Used only by Prisma migrations (`prisma.config.ts`).

Prisma 7 no longer reads URLs from `schema.prisma`; the CLI takes `DIRECT_URL` from
`prisma.config.ts` and the app passes the pooled URL to a driver adapter (`src/lib/db.ts`).

## Steps
1. **Create the Neon project** in the Neon console; pick a region near your Vercel region.
2. **Branches**: keep `main` as production; create a `dev` branch for local work and
   a `preview` branch for Vercel preview deployments.
3. **Get both strings** from each branch's Connect dialog (toggle "Pooled connection").
4. **Local**: copy `.env.example` to `.env`, fill the `dev` branch strings. Never commit `.env`.
5. **Migrate**: `npm run db:migrate` locally (dev branch). In production use `npm run db:deploy`
   (`prisma migrate deploy`) - never `migrate dev` or `db push` against production.
6. **GitHub -> Vercel**: push the repo, import it in Vercel.
7. **Vercel env vars**: set `DATABASE_URL`/`DIRECT_URL` separately for *Production* (main branch)
   and *Preview* (preview branch) so previews can never touch production data.
8. **Create the organizer** once per database:
   `ORGANIZER_EMAIL=... ORGANIZER_NAME=... ORGANIZER_PASSWORD=... npm run organizer:create`
   (run from a trusted machine with that database's `DIRECT_URL`).
9. **Deploy** production, then sign in and open `/trips` to confirm database connectivity.

Status: not yet deployed (Phase 7).
