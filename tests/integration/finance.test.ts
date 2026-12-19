// Integration tests for the money-moving services, run against the DEV Neon branch.
// Each run creates two throwaway organizers and removes everything it created.
import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { D } from "@/lib/finance/money";
import { DomainError, NeedsConfirmation, loadLedger } from "@/lib/services/core";
import { createTrip, updateTrip, changeTripStatus } from "@/lib/services/trips";
import { addParticipant, setParticipantActive } from "@/lib/services/participants";
import { recordPayment, reversePayment } from "@/lib/services/collections";
import { createCategory, createExpense, recordRefund, reverseExpense, updateExpense } from "@/lib/services/expenses";

const stamp = Date.now();
let orgA: string;
let orgB: string;
const tripIds: string[] = [];

const tripInput = (name: string) => ({
  name, destination: "Ella", startDate: "2026-03-01", endDate: "2026-03-05",
  estimatedBudget: D(100000), currency: "LKR", contributionPerPerson: D(10000),
});
const key = () => `k-${stamp}-${Math.random().toString(36).slice(2)}`;

async function newTrip(name: string, people: string[], organizer = orgA) {
  const trip = await createTrip(organizer, tripInput(`${name}-${stamp}`));
  tripIds.push(trip.id);
  const ids: Record<string, string> = {};
  for (const p of people) ids[p] = (await addParticipant(organizer, trip.id, { fullName: p }, false)).id;
  const categoryId = (await db.expenseCategory.findFirstOrThrow({ where: { tripId: trip.id, name: "Food" } })).id;
  return { trip, ids, categoryId };
}
const pay = (tripId: string, participantId: string, amount: string, confirmed = false, k = key(), organizer = orgA) =>
  recordPayment(organizer, tripId, { participantId, amount: D(amount), method: "CASH", paidAt: new Date(), idempotencyKey: k }, confirmed);
const spend = (
  tripId: string, categoryId: string, amount: string, source: "GROUP_FUND" | "PERSONAL", paidById?: string, confirmed = false, k = key(),
) => createExpense(orgA, tripId, { description: "x", categoryId, amount: D(amount), incurredAt: new Date(), paymentSource: source, paidById, idempotencyKey: k }, confirmed);

beforeAll(async () => {
  const mk = (n: string) => db.user.create({ data: { email: `it-${n}-${stamp}@example.invalid`, name: n, passwordHash: "x" } });
  [orgA, orgB] = (await Promise.all([mk("a"), mk("b")])).map((u) => u.id);
});

afterAll(async () => {
  // Foreign keys are RESTRICT by design, so delete children first.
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

describe("trips", () => {
  it("creates a trip with the 8 default categories and an audit entry", async () => {
    const { trip } = await newTrip("seed", []);
    expect(await db.expenseCategory.count({ where: { tripId: trip.id } })).toBe(8);
    expect(await db.auditLog.count({ where: { tripId: trip.id, entityType: "Trip", action: "CREATE" } })).toBe(1);
    expect(trip.currency).toBe("LKR");
  });

  it("scenario B: partial payments accumulate and outstanding is exact", async () => {
    const { trip, ids } = await newTrip("partial", ["A", "B"]);
    await pay(trip.id, ids.A, "4000");
    await pay(trip.id, ids.A, "3500.50");
    const l = await loadLedger(trip.id);
    const a = l.participants.find((p) => p.id === ids.A)!;
    expect(a.paid.toString()).toBe("7500.5");
    expect(a.outstanding.toString()).toBe("2499.5");
    expect(l.totalOutstanding.toString()).toBe("12499.5");
    expect(l.expectedCollection.toString()).toBe("20000");
  });
});

describe("idempotency and confirmations", () => {
  it("replaying the same idempotency key creates exactly one payment", async () => {
    const { trip, ids } = await newTrip("idem", ["A"]);
    const k = key();
    const first = await pay(trip.id, ids.A, "1000", false, k);
    const second = await pay(trip.id, ids.A, "1000", false, k);
    expect(second.replayed).toBe(true);
    expect(second.contribution.id).toBe(first.contribution.id);
    expect(await db.contribution.count({ where: { tripId: trip.id } })).toBe(1);
  });

  it("concurrent identical submits still create one payment", async () => {
    const { trip, ids } = await newTrip("race", ["A"]);
    const k = key();
    await Promise.all([pay(trip.id, ids.A, "500", false, k), pay(trip.id, ids.A, "500", false, k), pay(trip.id, ids.A, "500", false, k)]);
    expect(await db.contribution.count({ where: { tripId: trip.id } })).toBe(1);
  });

  it("overpayment needs explicit confirmation and the excess is kept as credit", async () => {
    const { trip, ids } = await newTrip("over", ["A"]);
    await expect(pay(trip.id, ids.A, "12000")).rejects.toBeInstanceOf(NeedsConfirmation);
    expect(await db.contribution.count({ where: { tripId: trip.id } })).toBe(0);
    await pay(trip.id, ids.A, "12000", true);
    const a = (await loadLedger(trip.id)).participants[0];
    expect(a.overpaid.toString()).toBe("2000");
    expect(a.paid.toString()).toBe("12000");
  });

  it("rejects non-positive amounts at the database level", async () => {
    const { trip, ids } = await newTrip("zero", ["A"]);
    await expect(db.contribution.create({ data: { tripId: trip.id, participantId: ids.A, amount: "-5", method: "CASH", paidAt: new Date(), idempotencyKey: key() } })).rejects.toThrow();
  });
});

describe("reversals", () => {
  it("a reversed payment stays visible but leaves the totals; double reverse fails", async () => {
    const { trip, ids } = await newTrip("rev", ["A"]);
    const { contribution } = await pay(trip.id, ids.A, "5000");
    await reversePayment(orgA, trip.id, contribution.id, "entered twice by mistake");
    const row = await db.contribution.findUniqueOrThrow({ where: { id: contribution.id } });
    expect(row.status).toBe("REVERSED");
    expect((await loadLedger(trip.id)).totalCollected.toString()).toBe("0");
    await expect(reversePayment(orgA, trip.id, contribution.id, "again please")).rejects.toBeInstanceOf(DomainError);
    expect(await db.auditLog.count({ where: { tripId: trip.id, entityId: contribution.id, action: "REVERSE" } })).toBe(1);
  });
});

describe("expenses", () => {
  it("scenario C: a personal expense creates a credit and does not touch group cash", async () => {
    const { trip, ids, categoryId } = await newTrip("personal", ["A", "B"]);
    await pay(trip.id, ids.A, "10000");
    await pay(trip.id, ids.B, "10000");
    await spend(trip.id, categoryId, "6000", "PERSONAL", ids.A);
    const l = await loadLedger(trip.id);
    expect(l.groupCash.toString()).toBe("20000");
    const a = l.participants.find((p) => p.id === ids.A)!;
    expect(a.personalPaid.toString()).toBe("6000");
    expect(a.netBalance.toString()).toBe("13000"); // 10000 + 6000 - 3000
    expect(l.participants.find((p) => p.id === ids.B)!.netBalance.toString()).toBe("7000");
    expect(l.reconciliation.ok).toBe(true);
  });

  it("a personal expense must name a payer from this trip", async () => {
    const { trip, categoryId } = await newTrip("nopayer", ["A"]);
    await expect(spend(trip.id, categoryId, "100", "PERSONAL", undefined)).rejects.toBeInstanceOf(DomainError);
    const other = await newTrip("otherpeople", ["Z"]);
    await expect(spend(trip.id, categoryId, "100", "PERSONAL", other.ids.Z)).rejects.toBeInstanceOf(DomainError);
  });

  it("a group expense above available cash needs confirmation", async () => {
    const { trip, ids, categoryId } = await newTrip("cash", ["A"]);
    await pay(trip.id, ids.A, "1000");
    await expect(spend(trip.id, categoryId, "1500", "GROUP_FUND")).rejects.toBeInstanceOf(NeedsConfirmation);
    await spend(trip.id, categoryId, "1500", "GROUP_FUND", undefined, true);
    expect((await loadLedger(trip.id)).groupCash.toString()).toBe("-500");
  });

  it("duplicate expense submits (same key) create one expense", async () => {
    const { trip, ids, categoryId } = await newTrip("dupexp", ["A"]);
    await pay(trip.id, ids.A, "10000");
    const k = key();
    await spend(trip.id, categoryId, "300", "GROUP_FUND", undefined, false, k);
    const again = await spend(trip.id, categoryId, "300", "GROUP_FUND", undefined, false, k);
    expect(again.replayed).toBe(true);
    expect((await loadLedger(trip.id)).totalExpenses.toString()).toBe("300");
  });

  it("rejects a category that belongs to another trip", async () => {
    const mine = await newTrip("catmine", ["A"]);
    const theirs = await newTrip("cattheirs", ["A"]);
    await expect(spend(mine.trip.id, theirs.categoryId, "100", "GROUP_FUND")).rejects.toBeInstanceOf(DomainError);
  });

  it("editing writes an audit entry with old and new values", async () => {
    const { trip, ids, categoryId } = await newTrip("edit", ["A"]);
    await pay(trip.id, ids.A, "10000");
    const { expense } = await spend(trip.id, categoryId, "400", "GROUP_FUND");
    await updateExpense(orgA, trip.id, expense.id, { description: "changed", categoryId, amount: D(450), incurredAt: new Date(), paymentSource: "GROUP_FUND" }, false);
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: expense.id, action: "UPDATE" } });
    expect(JSON.stringify(log.oldValue)).toContain("400");
    expect(JSON.stringify(log.newValue)).toContain("450");
  });

  it("custom categories can be added and duplicates are refused", async () => {
    const { trip } = await newTrip("cats", []);
    await createCategory(orgA, trip.id, "Souvenirs");
    await expect(createCategory(orgA, trip.id, "souvenirs")).rejects.toBeInstanceOf(DomainError);
  });
});

describe("scenario D: refunds", () => {
  it("restores group cash, is capped at the remaining amount, is atomic and idempotent", async () => {
    const { trip, ids, categoryId } = await newTrip("refund", ["A", "B"]);
    await pay(trip.id, ids.A, "10000");
    await pay(trip.id, ids.B, "10000");
    const { expense } = await spend(trip.id, categoryId, "8000", "GROUP_FUND");
    expect((await loadLedger(trip.id)).groupCash.toString()).toBe("12000");

    const k = key();
    await recordRefund(orgA, trip.id, expense.id, { amount: D(3000), reason: "booking cancelled", idempotencyKey: k });
    const replay = await recordRefund(orgA, trip.id, expense.id, { amount: D(3000), reason: "booking cancelled", idempotencyKey: k });
    expect(replay.replayed).toBe(true);
    let l = await loadLedger(trip.id);
    expect(l.totalExpenses.toString()).toBe("5000");
    expect(l.groupCash.toString()).toBe("15000");
    expect(l.participants.find((p) => p.id === ids.A)!.expenseShare.toString()).toBe("2500");

    await expect(recordRefund(orgA, trip.id, expense.id, { amount: D(5000.01), reason: "too much", idempotencyKey: key() })).rejects.toBeInstanceOf(DomainError);
    expect(await db.financialAdjustment.count({ where: { tripId: trip.id } })).toBe(1); // failed refund left nothing behind

    await recordRefund(orgA, trip.id, expense.id, { amount: D(5000), reason: "rest", idempotencyKey: key() });
    l = await loadLedger(trip.id);
    expect(l.totalExpenses.toString()).toBe("0");
    expect(l.reconciliation.ok).toBe(true);
  });

  it("reversing an expense drops it and its refunds from the totals", async () => {
    const { trip, ids, categoryId } = await newTrip("revexp", ["A"]);
    await pay(trip.id, ids.A, "10000");
    const { expense } = await spend(trip.id, categoryId, "2000", "GROUP_FUND");
    await recordRefund(orgA, trip.id, expense.id, { amount: D(500), reason: "partial", idempotencyKey: key() });
    await reverseExpense(orgA, trip.id, expense.id, "recorded on wrong trip");
    const l = await loadLedger(trip.id);
    expect(l.totalExpenses.toString()).toBe("0");
    expect(l.groupCash.toString()).toBe("10000");
  });
});

describe("spec example through the services", () => {
  it("four participants: balances +15000, 0, +5000, 0 and group cash 20000", async () => {
    const { trip, ids, categoryId } = await newTrip("spec", ["Asanka", "Kasun", "Nimal", "Tharindu"]);
    for (const n of Object.keys(ids)) await pay(trip.id, ids[n], "10000");
    await spend(trip.id, categoryId, "15000", "PERSONAL", ids.Asanka);
    await spend(trip.id, categoryId, "5000", "PERSONAL", ids.Nimal);
    await spend(trip.id, categoryId, "20000", "GROUP_FUND");
    const l = await loadLedger(trip.id);
    const net = (n: string) => l.participants.find((p) => p.id === ids[n])!.netBalance.toString();
    expect([net("Asanka"), net("Kasun"), net("Nimal"), net("Tharindu")]).toEqual(["15000", "0", "5000", "0"]);
    expect(l.groupCash.toString()).toBe("20000");
    expect(l.totalExpenses.toString()).toBe("40000");
    expect(l.reconciliation.ok).toBe(true);
  });
});

describe("roster and contribution changes", () => {
  it("changing the contribution after money moved needs confirmation with a preview, and keeps history", async () => {
    const { trip, ids } = await newTrip("recalc", ["A", "B"]);
    const { contribution } = await pay(trip.id, ids.A, "10000");
    const changed = { ...tripInput(`recalc-${stamp}`), contributionPerPerson: D(12000) };
    const err = await updateTrip(orgA, trip.id, changed, false).catch((e) => e);
    expect(err).toBeInstanceOf(NeedsConfirmation);
    expect((err as NeedsConfirmation).details.join(" ")).toContain("Expected collection");
    await updateTrip(orgA, trip.id, changed, true);
    const l = await loadLedger(trip.id);
    expect(l.expectedCollection.toString()).toBe("24000");
    expect((await db.contribution.findUniqueOrThrow({ where: { id: contribution.id } })).amount.toString()).toBe("10000");
  });

  it("adding a participant after activity needs confirmation; deactivating one with money is blocked", async () => {
    const { trip, ids } = await newTrip("roster", ["A"]);
    await pay(trip.id, ids.A, "1000");
    await expect(addParticipant(orgA, trip.id, { fullName: "Late" }, false)).rejects.toBeInstanceOf(NeedsConfirmation);
    await addParticipant(orgA, trip.id, { fullName: "Late" }, true);
    await expect(setParticipantActive(orgA, trip.id, ids.A, false, true)).rejects.toBeInstanceOf(DomainError);
  });
});

describe("scenario F: authorization", () => {
  it("another organizer cannot read or write a trip's financial records", async () => {
    const { trip, ids, categoryId } = await newTrip("secret", ["A"]);
    await pay(trip.id, ids.A, "5000");
    await expect(pay(trip.id, ids.A, "1", false, key(), orgB)).rejects.toBeInstanceOf(DomainError);
    await expect(addParticipant(orgB, trip.id, { fullName: "Mallory" }, false)).rejects.toBeInstanceOf(DomainError);
    await expect(createExpense(orgB, trip.id, { description: "x", categoryId, amount: D(1), incurredAt: new Date(), paymentSource: "GROUP_FUND", idempotencyKey: key() }, true)).rejects.toBeInstanceOf(DomainError);
    await expect(updateTrip(orgB, trip.id, tripInput("hijack"), true)).rejects.toBeInstanceOf(DomainError);
    expect(await db.trip.findFirst({ where: { id: trip.id, organizerId: orgB } })).toBeNull();
    expect(await db.contribution.count({ where: { tripId: trip.id } })).toBe(1);
  });
});

describe("locked trips", () => {
  it("completed trips reject new payments and expenses", async () => {
    const { trip, ids, categoryId } = await newTrip("locked", ["A"]);
    await changeTripStatus(orgA, trip.id, "ACTIVE");
    await changeTripStatus(orgA, trip.id, "COMPLETED");
    await expect(pay(trip.id, ids.A, "100")).rejects.toBeInstanceOf(DomainError);
    await expect(spend(trip.id, categoryId, "100", "GROUP_FUND", undefined, true)).rejects.toBeInstanceOf(DomainError);
    await expect(changeTripStatus(orgA, trip.id, "ACTIVE")).rejects.toBeInstanceOf(DomainError);
  });
});
