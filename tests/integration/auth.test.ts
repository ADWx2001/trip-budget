// Runs against the DEV Neon branch (DATABASE_URL from .env). Cleans up its own rows.
import "dotenv/config";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { isLoginLimited, recordLoginAttempt } from "@/lib/auth/rate-limit";
import { hashPassword, verifyPassword } from "@/lib/auth/password";

const KEY = `itest-${Date.now()}|127.0.0.1`;
const EMAIL = `itest-${Date.now()}@example.invalid`;

afterAll(async () => {
  await db.loginAttempt.deleteMany({ where: { key: KEY } });
  await db.user.deleteMany({ where: { email: EMAIL } });
});

describe("login rate limit (real database)", () => {
  it("locks after 5 failures and clears on success", async () => {
    expect(await isLoginLimited(KEY)).toBe(false);
    for (let i = 0; i < 5; i++) await recordLoginAttempt(KEY, false);
    expect(await isLoginLimited(KEY)).toBe(true);
    await recordLoginAttempt(KEY, true);
    expect(await isLoginLimited(KEY)).toBe(false);
  });
});

describe("user storage and constraints (real database)", () => {
  it("stores a verifiable hash and enforces unique email", async () => {
    const passwordHash = await hashPassword("integration-pass-1");
    await db.user.create({ data: { email: EMAIL, name: "T", passwordHash } });
    const found = await db.user.findUnique({ where: { email: EMAIL } });
    expect(await verifyPassword("integration-pass-1", found!.passwordHash)).toBe(true);
    await expect(db.user.create({ data: { email: EMAIL, name: "T2", passwordHash } })).rejects.toThrow();
  });

  it("rejects a non-positive contribution via the CHECK constraint", async () => {
    const user = await db.user.findUniqueOrThrow({ where: { email: EMAIL } });
    const trip = await db.trip.create({
      data: {
        organizerId: user.id, name: "t", destination: "d",
        startDate: new Date("2026-01-01"), endDate: new Date("2026-01-02"),
        estimatedBudget: "1000", contributionPerPerson: "100",
      },
    });
    const p = await db.participant.create({ data: { tripId: trip.id, fullName: "P" } });
    await expect(
      db.contribution.create({
        data: { tripId: trip.id, participantId: p.id, amount: "0", method: "CASH", paidAt: new Date(), idempotencyKey: "k1" },
      }),
    ).rejects.toThrow();
    // Contribution/participant/trip rows use onDelete: Restrict, so clean up children first.
    await db.participant.delete({ where: { id: p.id } });
    await db.trip.delete({ where: { id: trip.id } });
  });
});
