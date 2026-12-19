import "dotenv/config";
import { defineConfig } from "prisma/config";

// The Prisma CLI (migrate, db pull, ...) must use Neon's DIRECT (non-pooler)
// connection string. The app runtime uses the pooled DATABASE_URL through a
// driver adapter (see src/lib/db.ts).
//
// process.env is used instead of env() so `prisma generate` works in CI/build
// without database credentials.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    url: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "",
  },
});
