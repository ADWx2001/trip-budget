// Operator-run recovery: sets a new password for an EXISTING organizer, signs out all their sessions
// and clears login-attempt throttling. There is no web "forgot password" flow.
//
//   DIRECT_URL=... ORGANIZER_EMAIL=... ORGANIZER_PASSWORD=... npm run organizer:reset
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { hashPassword, MIN_PASSWORD_LENGTH } from "../src/lib/auth/password";

async function main() {
  const email = process.env.ORGANIZER_EMAIL?.trim().toLowerCase();
  const password = process.env.ORGANIZER_PASSWORD;
  const url = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error("DIRECT_URL or DATABASE_URL must be set");
  if (!email || !password) throw new Error("ORGANIZER_EMAIL and ORGANIZER_PASSWORD are required");
  if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (!user) throw new Error("No organizer with that email.");
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(password) } }),
      prisma.session.deleteMany({ where: { userId: user.id } }),
      prisma.loginAttempt.deleteMany({}),
    ]);
    console.log(`Password reset for ${email}; all sessions signed out.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
