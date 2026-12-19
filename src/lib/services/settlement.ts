import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/finance/format";
import { ZERO, type Money } from "@/lib/finance/money";
import {
  GROUP, ROUNDING_METHOD, buildSettlementPlan, computeProgress, previewFingerprint, type SettlementPlan, type Transfer,
} from "@/lib/finance/settlement";
import { DomainError, findOwnedTrip, isUniqueViolation, loadLedger, writeAudit, type Tx } from "./core";

/** The most recent settlement for the trip, whatever its status. */
export async function getLatestSettlement(tripId: string) {
  return db.settlement.findFirst({
    where: { tripId },
    orderBy: { createdAt: "desc" },
    include: { participants: { include: { participant: { select: { fullName: true } } } }, payments: { orderBy: { createdAt: "asc" } } },
  });
}

/** Live plan from persisted rows: what the preview screen shows. Always recomputed, never cached. */
export async function loadLivePlan(tripId: string, client: Tx | typeof db = db): Promise<SettlementPlan> {
  return buildSettlementPlan(await loadLedger(tripId, client));
}

async function ownedOrThrow(organizerId: string, tripId: string) {
  const trip = await findOwnedTrip(tripId, organizerId);
  if (!trip) throw new DomainError("Trip not found.");
  return trip;
}

export async function startSettlement(organizerId: string, tripId: string) {
  const trip = await ownedOrThrow(organizerId, tripId);
  if (trip.status !== "PLANNING" && trip.status !== "ACTIVE") {
    throw new DomainError(`A ${trip.status.toLowerCase()} trip cannot start a settlement.`);
  }
  const roster = await db.participant.count({ where: { tripId, isActive: true } });
  if (roster === 0) throw new DomainError("Add at least one participant before settling.");

  try {
    return await db.$transaction(async (tx) => {
      const s = await tx.settlement.create({ data: { tripId, status: "DRAFT" } });
      await writeAudit(tx, { tripId, actorId: organizerId, entityType: "Settlement", entityId: s.id, action: "CREATE", newValue: { status: "DRAFT" } });
      return s;
    });
  } catch (err) {
    // The partial unique index allows one open (DRAFT/PREVIEW/FINALIZED) settlement per trip.
    if (isUniqueViolation(err)) throw new DomainError("A settlement is already in progress for this trip.");
    throw err;
  }
}

/** DRAFT/PREVIEW -> PREVIEW, remembering the figures the organizer reviewed. */
export async function refreshPreview(organizerId: string, tripId: string, settlementId: string) {
  await ownedOrThrow(organizerId, tripId);
  return db.$transaction(async (tx) => {
    const s = await tx.settlement.findFirst({ where: { id: settlementId, tripId, status: { in: ["DRAFT", "PREVIEW"] } } });
    if (!s) throw new DomainError("This settlement is not in draft or preview.");
    const plan = await loadLivePlan(tripId, tx);
    await tx.settlement.update({
      where: { id: settlementId },
      data: { status: "PREVIEW", rulesSnapshot: { preview: { fingerprint: previewFingerprint(plan), reconciled: plan.reconciled } } },
    });
    await writeAudit(tx, { tripId, actorId: organizerId, entityType: "Settlement", entityId: settlementId, action: "UPDATE", oldValue: { status: s.status }, newValue: { status: "PREVIEW", reconciled: plan.reconciled } });
    return plan;
  });
}

const transferToJson = (t: Transfer) => ({ from: t.from, to: t.to, amount: t.amount.toFixed(2) });

/**
 * Finalizes a reviewed preview. Atomic and SERIALIZABLE: the figures are recomputed from
 * confirmed transactions inside the transaction, checked against what was previewed and
 * against the reconciliation invariant, then snapshotted. The trip becomes COMPLETED,
 * which locks all ordinary financial edits.
 */
export async function finalizeSettlement(organizerId: string, tripId: string, settlementId: string) {
  const trip = await ownedOrThrow(organizerId, tripId);
  try {
    return await db.$transaction(
      async (tx) => {
        const s = await tx.settlement.findFirst({ where: { id: settlementId, tripId } });
        if (!s) throw new DomainError("Settlement not found.");
        if (s.status !== "PREVIEW") throw new DomainError("Review the preview before finalizing.");

        const ledger = await loadLedger(tripId, tx);
        const plan = buildSettlementPlan(ledger);

        // 1. Reconciliation: sum of participant balances must equal group cash.
        if (!plan.reconciled) {
          throw new DomainError(
            `Reconciliation error: participant balances do not add up to group cash (difference ${formatMoney(plan.unallocatedCash, trip.currency)}). ` +
              "Settlement cannot be finalized until this is resolved.",
          );
        }
        // 2. The organizer must have reviewed THESE numbers.
        const previewed = (s.rulesSnapshot as { preview?: { fingerprint?: string } } | null)?.preview?.fingerprint;
        if (previewed !== previewFingerprint(plan)) {
          throw new DomainError("The figures changed since the preview was reviewed. Refresh the preview and review it again.");
        }

        // 3. Claim the row (guards against a concurrent double finalize), then snapshot.
        const claimed = await tx.settlement.updateMany({
          where: { id: settlementId, status: "PREVIEW" },
          data: {
            status: "FINALIZED",
            finalizedAt: new Date(),
            totalExpensesSnapshot: plan.totalExpenses,
            groupCashSnapshot: plan.groupCash,
            rulesSnapshot: {
              currency: trip.currency,
              contributionPerPerson: trip.contributionPerPerson.toFixed(2),
              participantCount: plan.balances.length,
              roundingMethod: ROUNDING_METHOD,
              transfers: plan.transfers.map(transferToJson),
            },
          },
        });
        if (claimed.count !== 1) throw new DomainError("This settlement was already finalized.");

        await tx.settlementParticipant.createMany({
          data: plan.balances.map((b) => ({
            settlementId,
            participantId: b.participantId,
            contributionSnapshot: b.contributions,
            personalExpenseSnapshot: b.personalExpenses,
            expenseShare: b.expenseShare,
            netBalance: b.netBalance,
            status: b.netBalance.isZero() ? ("SETTLED" as const) : ("PENDING" as const),
          })),
        });

        await tx.trip.update({ where: { id: tripId }, data: { status: "COMPLETED" } });
        const everyoneSquare = plan.balances.every((b) => b.netBalance.isZero());
        if (everyoneSquare && plan.groupCash.isZero()) {
          await tx.settlement.update({ where: { id: settlementId }, data: { status: "SETTLED" } });
        }
        await writeAudit(tx, {
          tripId, actorId: organizerId, entityType: "Settlement", entityId: settlementId, action: "FINALIZE",
          oldValue: { status: "PREVIEW" },
          newValue: { totalExpenses: plan.totalExpenses.toFixed(2), groupCash: plan.groupCash.toFixed(2), balances: plan.balances.map((b) => [b.fullName, b.netBalance.toFixed(2)]) },
        });
        return plan;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034") {
      throw new DomainError("Records changed while finalizing. Nothing was saved; please review and try again.");
    }
    throw err;
  }
}

/**
 * Documented reopening: only before any settlement payment exists. The finalized snapshot is
 * copied into the audit log with the reason, then the settlement returns to DRAFT and the trip
 * to ACTIVE so ordinary corrections are possible again.
 */
export async function reopenSettlement(organizerId: string, tripId: string, settlementId: string, reason: string) {
  await ownedOrThrow(organizerId, tripId);
  await db.$transaction(async (tx) => {
    const s = await tx.settlement.findFirst({
      where: { id: settlementId, tripId, status: "FINALIZED" },
      include: { participants: true, _count: { select: { payments: true } } },
    });
    if (!s) throw new DomainError("Only a finalized settlement can be reopened.");
    if (s._count.payments > 0) throw new DomainError("Settlement payments have been recorded, so this settlement can no longer be reopened.");

    await writeAudit(tx, {
      tripId, actorId: organizerId, entityType: "Settlement", entityId: settlementId, action: "REOPEN",
      oldValue: { status: s.status, groupCash: s.groupCashSnapshot, totalExpenses: s.totalExpensesSnapshot, rules: s.rulesSnapshot, balances: s.participants },
      newValue: { status: "DRAFT", reason },
    });
    await tx.settlementParticipant.deleteMany({ where: { settlementId } });
    await tx.settlement.update({
      where: { id: settlementId },
      data: { status: "DRAFT", finalizedAt: null, totalExpensesSnapshot: null, groupCashSnapshot: null, rulesSnapshot: Prisma.JsonNull },
    });
    await tx.trip.update({ where: { id: tripId }, data: { status: "ACTIVE" } });
  });
}

export interface SettlementPaymentInput {
  /** Participant id, or null when the group cash pot pays. */
  senderId: string | null;
  /** Participant id, or null when the pot receives. */
  receiverId: string | null;
  amount: Money;
  method: "CASH" | "BANK_TRANSFER" | "OTHER";
  paidAt: Date;
  reference?: string;
  idempotencyKey: string;
}

/**
 * Records an actual settlement payment. Rules: a payer must owe money, a receiver must be owed
 * money, neither may be overpaid, and the pot cannot pay out more cash than it holds.
 * Serializable so two concurrent payments cannot both pass the "remaining" check.
 */
export async function recordSettlementPayment(organizerId: string, tripId: string, settlementId: string, input: SettlementPaymentInput) {
  const trip = await ownedOrThrow(organizerId, tripId);
  const m = (x: Money) => formatMoney(x, trip.currency);
  if (input.senderId === GROUP && input.receiverId === GROUP) throw new DomainError("Choose who is paying or receiving.");
  if (input.senderId !== null && input.senderId === input.receiverId) throw new DomainError("Payer and receiver must be different.");

  try {
    return await db.$transaction(
      async (tx) => {
        const s = await tx.settlement.findFirst({
          where: { id: settlementId, tripId }, include: { participants: true, payments: true },
        });
        if (!s) throw new DomainError("Settlement not found.");

        const replay = s.payments.find((p) => p.idempotencyKey === input.idempotencyKey);
        if (replay) return { payment: replay, replayed: true };

        if (s.status !== "FINALIZED") throw new DomainError(s.status === "SETTLED" ? "This settlement is already fully settled." : "Finalize the settlement first.");

        const progress = computeProgress(
          s.participants.map((p) => ({ participantId: p.participantId, netBalance: p.netBalance })),
          s.groupCashSnapshot ?? ZERO,
          s.payments.map((p) => ({ senderId: p.senderId, receiverId: p.receiverId, amount: p.amount })),
        );
        const remaining = (id: string) => progress.participants.find((p) => p.participantId === id);

        if (input.senderId) {
          const r = remaining(input.senderId);
          if (!r) throw new DomainError("The payer is not part of this settlement.");
          if (!r.remaining.isNegative()) throw new DomainError("This participant does not owe anything.");
          if (input.amount.greaterThan(r.remaining.abs())) throw new DomainError(`This participant only owes ${m(r.remaining.abs())} more.`);
        }
        if (input.receiverId) {
          const r = remaining(input.receiverId);
          if (!r) throw new DomainError("The receiver is not part of this settlement.");
          if (!r.remaining.greaterThan(0)) throw new DomainError("This participant is not owed anything.");
          if (input.amount.greaterThan(r.remaining)) throw new DomainError(`This participant is only owed ${m(r.remaining)} more.`);
        }
        if (input.senderId === GROUP && input.amount.greaterThan(progress.cashRemaining)) {
          throw new DomainError(`The group cash pot only holds ${m(progress.cashRemaining)}.`);
        }

        const payment = await tx.settlementPayment.create({
          data: {
            settlementId, senderId: input.senderId, receiverId: input.receiverId, amount: input.amount,
            method: input.method, paidAt: input.paidAt, reference: input.reference, idempotencyKey: input.idempotencyKey,
          },
        });

        const after = computeProgress(
          s.participants.map((p) => ({ participantId: p.participantId, netBalance: p.netBalance })),
          s.groupCashSnapshot ?? ZERO,
          [...s.payments, payment].map((p) => ({ senderId: p.senderId, receiverId: p.receiverId, amount: p.amount })),
        );
        for (const p of after.participants) {
          if (p.settled) await tx.settlementParticipant.updateMany({ where: { settlementId, participantId: p.participantId }, data: { status: "SETTLED" } });
        }
        if (after.allSettled && after.cashRemaining.isZero()) {
          await tx.settlement.update({ where: { id: settlementId }, data: { status: "SETTLED" } });
        }
        await writeAudit(tx, { tripId, actorId: organizerId, entityType: "SettlementPayment", entityId: payment.id, action: "CREATE", newValue: payment });
        return { payment, replayed: false };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034") {
      throw new DomainError("Another payment was recorded at the same time. Nothing was saved; please try again.");
    }
    if (isUniqueViolation(err)) {
      const winner = await db.settlementPayment.findFirstOrThrow({ where: { settlementId, idempotencyKey: input.idempotencyKey } });
      return { payment: winner, replayed: true };
    }
    throw err;
  }
}

