import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

// One client per server instance, created on first use (so `next build` does not
// need database credentials). In dev, hot reload re-evaluates modules, so the
// instance is cached on globalThis to avoid exhausting connections.
// DATABASE_URL must be Neon's POOLED connection string; migrations use DIRECT_URL
// through prisma.config.ts.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function getClient(): PrismaClient {
  if (globalForPrisma.prisma) return globalForPrisma.prisma;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }
  const client = new PrismaClient({
    adapter: new PrismaPg({ connectionString, max: 5 }),
  });
  globalForPrisma.prisma = client;
  return client;
}

export const db: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop) {
    const client = getClient();
    const value = Reflect.get(client, prop, client);
    return typeof value === "function" ? value.bind(client) : value;
  },
});
