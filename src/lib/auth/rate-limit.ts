import "server-only";
import { db } from "@/lib/db";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 5;

/** True when this key (email + IP) has too many failed logins in the window. Stored in Postgres; no Redis. */
export async function isLoginLimited(key: string): Promise<boolean> {
  const since = new Date(Date.now() - WINDOW_MS);
  const failures = await db.loginAttempt.count({
    where: { key, success: false, createdAt: { gte: since } },
  });
  return failures >= MAX_FAILURES;
}

export async function recordLoginAttempt(key: string, success: boolean): Promise<void> {
  await db.loginAttempt.create({ data: { key, success } });
  if (success) {
    // A good login clears the failure streak for this key.
    await db.loginAttempt.deleteMany({ where: { key, success: false } });
  }
}
