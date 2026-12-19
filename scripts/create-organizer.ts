// One-off, operator-run setup: creates the first organizer account.
// There is no public registration route and no default credentials.
//
//   ORGANIZER_EMAIL=... ORGANIZER_NAME=... ORGANIZER_PASSWORD=... npm run organizer:create
//
// Refuses to run if any user already exists.
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { hashPassword, MIN_PASSWORD_LENGTH } from "../src/lib/auth/password";

async function main() {
  const email = process.env.ORGANIZER_EMAIL?.trim().toLowerCase();
  const name = process.env.ORGANIZER_NAME?.trim();
  const password = process.env.ORGANIZER_PASSWORD;
  const url = process.env.DIRECT_URL ?? process.env.DATABASE_URL;

  if (!url) throw new Error("DIRECT_URL or DATABASE_URL must be set");
  if (!email || !name || !password) {
    throw new Error("ORGANIZER_EMAIL, ORGANIZER_NAME and ORGANIZER_PASSWORD are required");
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    if ((await prisma.user.count()) > 0) {
      throw new Error("An organizer already exists; refusing to create another.");
    }
    const user = await prisma.user.create({
      data: { email, name, passwordHash: await hashPassword(password) },
      select: { id: true, email: true },
    });
    console.log(`Created organizer ${user.email} (${user.id})`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
