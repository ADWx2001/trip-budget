import "server-only";
import { db } from "@/lib/db";
import type { Money } from "@/lib/finance/money";
import { formatMoney } from "@/lib/finance/format";
import {
  DomainError, NeedsConfirmation, assertWritable, findOwnedTrip, isUniqueViolation, loadLedger, writeAudit,
} from "./core";

export interface RecordPaymentInput {
  participantId: string;
  amount: Money;
  method: "CASH" | "BANK_TRANSFER" | "OTHER";
  paidAt: Date;
  reference?: string;
  description?: string;
  idempotencyKey: string;
}

/**
 * Records one payment. Safe to retry: the (tripId, idempotencyKey) unique index means a
 * double-click or network retry returns the original row instead of a second payment.
 * Paying more than the contribution is allowed but must be acknowledged; the excess is
 * kept as a credit (never discarded).
 */
export async function recordPayment(organizerId: string, tripId: string, input: RecordPaymentInput, confirmed: boolean) {
  const trip = await findOwnedTrip(tripId, organizerId);
  if (!trip) throw new DomainError("Trip not found.");
  assertWritable(trip);

  const replay = await db.contribution.findUnique({ where: { tripId_idempotencyKey: { tripId, idempotencyKey: input.idempotencyKey } } });
  if (replay) return { contribution: replay, replayed: true };

  const participant = await db.participant.findFirst({ where: { id: input.participantId, tripId } });
  if (!participant) throw new DomainError("Participant not found on this trip.");
  if (!participant.isActive) throw new DomainError("This participant is inactive.");

  if (!confirmed) {
    const ledger = await loadLedger(tripId);
    const p = ledger.participants.find((x) => x.id === participant.id);
    const after = (p?.paid ?? input.amount).plus(p ? input.amount : 0);
    if (after.greaterThan(trip.contributionPerPerson)) {
      const excess = after.minus(trip.contributionPerPerson);
      throw new NeedsConfirmation(
        `This payment is more than ${participant.fullName} owes.`,
        [
          `Agreed contribution: ${formatMoney(trip.contributionPerPerson, trip.currency)}`,
          `Total paid after this payment: ${formatMoney(after, trip.currency)}`,
          `Excess kept as a credit for ${participant.fullName}: ${formatMoney(excess, trip.currency)}`,
        ],
      );
    }
  }

  try {
    const contribution = await db.$transaction(async (tx) => {
      const c = await tx.contribution.create({
        data: {
          tripId, participantId: participant.id, amount: input.amount, method: input.method,
          paidAt: input.paidAt, reference: input.reference, description: input.description,
          idempotencyKey: input.idempotencyKey,
        },
      });
      await writeAudit(tx, { tripId, actorId: organizerId, entityType: "Contribution", entityId: c.id, action: "CREATE", newValue: c });
      return c;
    });
    return { contribution, replayed: false };
  } catch (err) {
    if (isUniqueViolation(err)) {
      // Lost a race with an identical concurrent submit: return the winner.
      const winner = await db.contribution.findUniqueOrThrow({ where: { tripId_idempotencyKey: { tripId, idempotencyKey: input.idempotencyKey } } });
      return { contribution: winner, replayed: true };
    }
    throw err;
  }
}

/** Voids a payment. The row stays in history as REVERSED and drops out of every total. */
export async function reversePayment(organizerId: string, tripId: string, contributionId: string, reason: string) {
  const trip = await findOwnedTrip(tripId, organizerId);
  if (!trip) throw new DomainError("Trip not found.");
  assertWritable(trip);

  await db.$transaction(async (tx) => {
    // Conditional update makes a double-reverse a no-op instead of a second audit entry.
    const res = await tx.contribution.updateMany({
      where: { id: contributionId, tripId, status: "CONFIRMED" },
      data: { status: "REVERSED", reversedAt: new Date(), reversalReason: reason },
    });
    if (res.count === 0) throw new DomainError("Payment not found or already reversed.");
    await writeAudit(tx, { tripId, actorId: organizerId, entityType: "Contribution", entityId: contributionId, action: "REVERSE", oldValue: { status: "CONFIRMED" }, newValue: { status: "REVERSED", reason } });
  });
}
