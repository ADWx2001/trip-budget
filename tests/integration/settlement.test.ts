// Settlement lifecycle against the DEV Neon branch. Creates and removes its own data.
import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { D } from "@/lib/finance/money";
import { DomainError } from "@/lib/services/core";
import { createTrip } from "@/lib/services/trips";
import { addParticipant } from "@/lib/services/participants";
import { recordPayment } from "@/lib/services/collections";
import { createExpense } from "@/lib/services/expenses";
import {
  finalizeSettlement, getLatestSettlement, loadLivePlan, recordSettlementPayment, refreshPreview, reopenSettlement, startSettlement,
} from "@/lib/services/settlement";

const stamp = Date.now();
let orgA: string;
let orgB: string;
const tripIds: string[] = [];
const key = () => `s-${stamp}-${Math.random().toString(36).slice(2)}`;

async function setup(name: string, people: string[], contributionEach = "10000") {
  const trip = await createTrip(orgA, {
    name: `${name}-${stamp}`, destination: "Kandy", startDate: "2026-05-01", endDate: "2026-05-03",
    estimatedBudget: D(100000), currency: "LKR", contributionPerPerson: D(10000),
  });
  tripIds.push(trip.id);
  const ids: Record<string, string> = {};
  for (const p of people) ids[p] = (await addParticipant(orgA, trip.id, { fullName: p }, false)).id;
  const categoryId = (await db.expenseCategory.findFirstOrThrow({ where: { tripId: trip.id, name: "Food" } })).id;
  const pay = (who: string, amount = contributionEach) =>
    recordPayment(orgA, trip.id, { participantId: ids[who], amount: D(amount), method: "CASH", paidAt: new Date(), idempotencyKey: key() }, true);
  const spend = (amount: string, source: "GROUP_FUND" | "PERSONAL", who?: string) =>
    createExpense(orgA, trip.id, { description: "x", categoryId, amount: D(amount), incurredAt: new Date(), paymentSource: source, paidById: who ? ids[who] : undefined, idempotencyKey: key() }, true);
  return { trip, ids, pay, spend };
}
const settlePay = (tripId: string, settlementId: string, senderId: string | null, receiverId: string | null, amount: string, k = key()) =>
  recordSettlementPayment(orgA, tripId, settlementId, { senderId, receiverId, amount: D(amount), method: "CASH", paidAt: new Date(), idempotencyKey: k });

async function toPreview(tripId: string) {
  const s = await startSettlement(orgA, tripId);
  await refreshPreview(orgA, tripId, s.id);
  return s;
}

beforeAll(async () => {
  const mk = (n: string) => db.user.create({ data: { email: `st-${n}-${stamp}@example.invalid`, name: n, passwordHash: "x" } });
  [orgA, orgB] = (await Promise.all([mk("a"), mk("b")])).map((u) => u.id);
});

afterAll(async () => {
  const sIds = (await db.settlement.findMany({ where: { tripId: { in: tripIds } }, select: { id: true } })).map((s) => s.id);
  await db.settlementPayment.deleteMany({ where: { settlementId: { in: sIds } } });
  await db.settlementParticipant.deleteMany({ where: { settlementId: { in: sIds } } });
  await db.settlement.deleteMany({ where: { tripId: { in: tripIds } } });
  const where = { tripId: { in: tripIds } };
  await db.auditLog.deleteMany({ where });
  await db.financialAdjustment.deleteMany({ where });
  await db.expense.deleteMany({ where });
  await db.contribution.deleteMany({ where });
  await db.expenseCategory.deleteMany({ where });
  await db.participant.deleteMany({ where });
  await db.trip.deleteMany({ where: { id: { in: tripIds } } });
  await db.user.deleteMany({ where: { id: { in: [orgA, orgB] } } });
});

describe("lifecycle with the spec example", () => {
  it("DRAFT -> PREVIEW -> FINALIZED -> SETTLED with snapshots, lock and payments", async () => {
    const { trip, ids, pay, spend } = await setup("lifecycle", ["Asanka", "Kasun", "Nimal", "Tharindu"]);
    for (const n of Object.keys(ids)) await pay(n);
    await spend("15000", "PERSONAL", "Asanka");
    await spend("5000", "PERSONAL", "Nimal");
    await spend("20000", "GROUP_FUND");

    const s = await startSettlement(orgA, trip.id);
    expect(s.status).toBe("DRAFT");
    await expect(finalizeSettlement(orgA, trip.id, s.id)).rejects.toBeInstanceOf(DomainError); // not previewed yet
    await expect(startSettlement(orgA, trip.id)).rejects.toBeInstanceOf(DomainError); // one open settlement at a time

    const preview = await refreshPreview(orgA, trip.id, s.id);
    expect(preview.reconciled).toBe(true);
    expect((await getLatestSettlement(trip.id))!.status).toBe("PREVIEW");

    await finalizeSettlement(orgA, trip.id, s.id);
    const fin = (await getLatestSettlement(trip.id))!;
    expect(fin.status).toBe("FINALIZED");
    expect(fin.groupCashSnapshot!.toString()).toBe("20000");
    expect(fin.totalExpensesSnapshot!.toString()).toBe("40000");
    const nets = Object.fromEntries(fin.participants.map((p) => [p.participant.fullName, p.netBalance.toString()]));
    expect(nets).toEqual({ Asanka: "15000", Kasun: "0", Nimal: "5000", Tharindu: "0" });
    expect(fin.participants.filter((p) => p.status === "SETTLED").map((p) => p.participant.fullName).sort()).toEqual(["Kasun", "Tharindu"]);
    expect((await db.trip.findUniqueOrThrow({ where: { id: trip.id } })).status).toBe("COMPLETED");
    expect(JSON.stringify(fin.rulesSnapshot)).toContain("transfers");
    expect(await db.auditLog.count({ where: { tripId: trip.id, entityId: s.id, action: "FINALIZE" } })).toBe(1);

    // Financial records are locked after finalization.
    await expect(spend("100", "GROUP_FUND")).rejects.toBeInstanceOf(DomainError);
    await expect(pay("Kasun", "1")).rejects.toBeInstanceOf(DomainError);

    // Payment rules.
    await expect(settlePay(trip.id, s.id, null, ids.Kasun, "1")).rejects.toBeInstanceOf(DomainError); // owed nothing
    await expect(settlePay(trip.id, s.id, null, ids.Asanka, "15000.01")).rejects.toBeInstanceOf(DomainError); // overpay
    await expect(settlePay(trip.id, s.id, ids.Kasun, ids.Asanka, "100")).rejects.toBeInstanceOf(DomainError); // payer owes nothing
    const k = key();
    const first = await settlePay(trip.id, s.id, null, ids.Asanka, "15000", k);
    const replay = await settlePay(trip.id, s.id, null, ids.Asanka, "15000", k);
    expect(replay.replayed).toBe(true);
    expect(replay.payment.id).toBe(first.payment.id);
    expect(await db.settlementPayment.count({ where: { settlementId: s.id } })).toBe(1);
    await expect(settlePay(trip.id, s.id, null, ids.Nimal, "5000.01")).rejects.toBeInstanceOf(DomainError);
    await settlePay(trip.id, s.id, null, ids.Nimal, "5000");

    const done = (await getLatestSettlement(trip.id))!;
    expect(done.status).toBe("SETTLED");
    expect(done.participants.every((p) => p.status === "SETTLED")).toBe(true);
    await expect(settlePay(trip.id, s.id, null, ids.Nimal, "1")).rejects.toBeInstanceOf(DomainError);
  });
});

describe("debtors and insufficient cash", () => {
  it("handles a participant who owes money: direct transfer, then pay-in to the pot", async () => {
    const { trip, ids, pay, spend } = await setup("debtor", ["A", "B"]);
    await pay("A"); // B pays nothing
    await spend("15000", "GROUP_FUND");
    const s = await toPreview(trip.id);
    await finalizeSettlement(orgA, trip.id, s.id);
    const fin = (await getLatestSettlement(trip.id))!;
    expect(fin.groupCashSnapshot!.toString()).toBe("-5000"); // shortfall
    const nets = Object.fromEntries(fin.participants.map((p) => [p.participant.fullName, p.netBalance.toString()]));
    expect(nets).toEqual({ A: "2500", B: "-7500" });

    await expect(settlePay(trip.id, s.id, null, ids.A, "2500")).rejects.toBeInstanceOf(DomainError); // pot has no cash yet
    await expect(settlePay(trip.id, s.id, ids.B, ids.A, "2500.01")).rejects.toBeInstanceOf(DomainError);
    await settlePay(trip.id, s.id, ids.B, ids.A, "2500");
    await settlePay(trip.id, s.id, ids.B, null, "5000");
    expect((await getLatestSettlement(trip.id))!.status).toBe("SETTLED");
  });
});

describe("scenario E: reconciliation protects finalization", () => {
  it("refuses to finalize when balances do not add up to group cash, and saves nothing", async () => {
    const { trip, ids, pay } = await setup("recon", ["A", "B"]);
    await pay("A");
    await pay("B", "5000");
    const s = await toPreview(trip.id);
    // Corrupt the books behind the service's back: B holds money but is off the roster.
    await db.participant.update({ where: { id: ids.B }, data: { isActive: false } });
    const live = await loadLivePlan(trip.id);
    expect(live.reconciled).toBe(false);

    const err = await finalizeSettlement(orgA, trip.id, s.id).catch((e) => e);
    expect(err).toBeInstanceOf(DomainError);
    expect((err as Error).message).toContain("Reconciliation error");
    const after = (await getLatestSettlement(trip.id))!;
    expect(after.status).toBe("PREVIEW"); // unchanged
    expect(after.participants).toHaveLength(0); // no partial snapshot (transaction rolled back)
    expect((await db.trip.findUniqueOrThrow({ where: { id: trip.id } })).status).not.toBe("COMPLETED");
  });
});

describe("preview must match what is finalized", () => {
  it("refuses a stale preview, accepts it after a refresh", async () => {
    const { trip, ids, pay } = await setup("stale", ["A", "B"]);
    await pay("A");
    const s = await toPreview(trip.id);
    await pay("B"); // figures change after the organizer reviewed
    const err = await finalizeSettlement(orgA, trip.id, s.id).catch((e) => e);
    expect(err).toBeInstanceOf(DomainError);
    expect((err as Error).message).toContain("changed since the preview");
    await refreshPreview(orgA, trip.id, s.id);
    await finalizeSettlement(orgA, trip.id, s.id);
    expect((await getLatestSettlement(trip.id))!.status).toMatch(/FINALIZED|SETTLED/);
    expect(ids.A).toBeTruthy();
  });

  it("concurrent finalize calls finalize exactly once", async () => {
    const { trip, pay } = await setup("race", ["A", "B"]);
    await pay("A");
    await pay("B");
    const s = await toPreview(trip.id);
    const results = await Promise.allSettled([finalizeSettlement(orgA, trip.id, s.id), finalizeSettlement(orgA, trip.id, s.id)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.settlementParticipant.count({ where: { settlementId: s.id } })).toBe(2);
    expect(await db.auditLog.count({ where: { tripId: trip.id, entityId: s.id, action: "FINALIZE" } })).toBe(1);
  });
});

describe("reopening", () => {
  it("is allowed before any payment, documented in the audit log, and restores editing", async () => {
    const { trip, ids, pay, spend } = await setup("reopen", ["A", "B"]);
    await pay("A");
    await pay("B");
    await spend("5000", "PERSONAL", "A");
    const s = await toPreview(trip.id);
    await finalizeSettlement(orgA, trip.id, s.id);
    await expect(reopenSettlement(orgA, trip.id, s.id, "x")).resolves.toBeUndefined();
    const reopened = (await getLatestSettlement(trip.id))!;
    expect(reopened.status).toBe("DRAFT");
    expect(reopened.participants).toHaveLength(0);
    expect((await db.trip.findUniqueOrThrow({ where: { id: trip.id } })).status).toBe("ACTIVE");
    const log = await db.auditLog.findFirstOrThrow({ where: { tripId: trip.id, entityId: s.id, action: "REOPEN" } });
    expect(JSON.stringify(log.oldValue)).toContain("balances");
    expect(JSON.stringify(log.newValue)).toContain("reason");
    await spend("100", "GROUP_FUND"); // editing works again
    expect(ids.A).toBeTruthy();
  });

  it("is refused once a settlement payment exists", async () => {
    const { trip, ids, pay, spend } = await setup("noreopen", ["A", "B"]);
    await pay("A");
    await pay("B");
    await spend("6000", "PERSONAL", "A");
    const s = await toPreview(trip.id);
    await finalizeSettlement(orgA, trip.id, s.id);
    await settlePay(trip.id, s.id, null, ids.A, "1000");
    await expect(reopenSettlement(orgA, trip.id, s.id, "too late")).rejects.toBeInstanceOf(DomainError);
  });
});

describe("authorization", () => {
  it("another organizer cannot start, preview, finalize or pay a settlement", async () => {
    const { trip, ids, pay } = await setup("authz", ["A"]);
    await pay("A");
    await expect(startSettlement(orgB, trip.id)).rejects.toBeInstanceOf(DomainError);
    const s = await toPreview(trip.id);
    await expect(refreshPreview(orgB, trip.id, s.id)).rejects.toBeInstanceOf(DomainError);
    await expect(finalizeSettlement(orgB, trip.id, s.id)).rejects.toBeInstanceOf(DomainError);
    await finalizeSettlement(orgA, trip.id, s.id);
    await expect(
      recordSettlementPayment(orgB, trip.id, s.id, { senderId: null, receiverId: ids.A, amount: D(1), method: "CASH", paidAt: new Date(), idempotencyKey: key() }),
    ).rejects.toBeInstanceOf(DomainError);
  });

  it("needs at least one participant", async () => {
    const { trip } = await setup("empty", []);
    await expect(startSettlement(orgA, trip.id)).rejects.toBeInstanceOf(DomainError);
  });
});
