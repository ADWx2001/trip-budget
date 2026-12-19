import "server-only";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/finance/format";
import {
  DomainError, NeedsConfirmation, assertWritable, findOwnedTrip, hasFinancialActivity, loadLedger, writeAudit,
} from "./core";

async function writableTrip(organizerId: string, tripId: string) {
  const trip = await findOwnedTrip(tripId, organizerId);
  if (!trip) throw new DomainError("Trip not found.");
  assertWritable(trip);
  return trip;
}

/** Roster changes alter everyone's equal share, so they need a preview once money has moved. */
async function rosterPreview(tripId: string, currency: string, delta: 1 | -1): Promise<string[]> {
  const before = await loadLedger(tripId);
  const n = before.participantCount;
  const after = n + delta;
  const perHead = (total: typeof before.totalExpenses, count: number) =>
    count > 0 ? formatMoney(total.div(count).toDecimalPlaces(2), currency) : "n/a";
  return [
    `Participants: ${n} -> ${after}`,
    `Expected collection: ${formatMoney(before.expectedCollection, currency)} -> ${formatMoney(before.expectedCollection.div(Math.max(n, 1)).mul(after), currency)}`,
    `Equal expense share (approx.): ${perHead(before.totalExpenses, n)} -> ${perHead(before.totalExpenses, after)}`,
    "Recorded payments and expenses are not changed.",
  ];
}

export async function addParticipant(
  organizerId: string, tripId: string, input: { fullName: string; phone?: string }, confirmed: boolean,
) {
  const trip = await writableTrip(organizerId, tripId);
  if (!confirmed && (await hasFinancialActivity(tripId))) {
    throw new NeedsConfirmation("Money has already been recorded. Adding a participant changes everyone's equal share.", await rosterPreview(tripId, trip.currency, 1));
  }
  return db.$transaction(async (tx) => {
    const p = await tx.participant.create({ data: { tripId, fullName: input.fullName, phone: input.phone } });
    await writeAudit(tx, { tripId, actorId: organizerId, entityType: "Participant", entityId: p.id, action: "CREATE", newValue: p });
    return p;
  });
}

export async function updateParticipant(
  organizerId: string, tripId: string, participantId: string, input: { fullName: string; phone?: string },
) {
  await writableTrip(organizerId, tripId);
  const existing = await db.participant.findFirst({ where: { id: participantId, tripId } });
  if (!existing) throw new DomainError("Participant not found.");
  return db.$transaction(async (tx) => {
    const p = await tx.participant.update({ where: { id: participantId }, data: { fullName: input.fullName, phone: input.phone ?? null } });
    await writeAudit(tx, { tripId, actorId: organizerId, entityType: "Participant", entityId: p.id, action: "UPDATE", oldValue: existing, newValue: p });
    return p;
  });
}

/**
 * Deactivation is blocked while the participant has confirmed money on record, because
 * the roster would no longer reconcile (see docs/ACCOUNTING_RULES.md, "Roster").
 */
export async function setParticipantActive(
  organizerId: string, tripId: string, participantId: string, active: boolean, confirmed: boolean,
) {
  const trip = await writableTrip(organizerId, tripId);
  const existing = await db.participant.findFirst({ where: { id: participantId, tripId } });
  if (!existing) throw new DomainError("Participant not found.");
  if (existing.isActive === active) return existing;

  if (!active) {
    const [paid, spent] = await Promise.all([
      db.contribution.count({ where: { tripId, participantId, status: "CONFIRMED" } }),
      db.expense.count({ where: { tripId, paidById: participantId, status: "CONFIRMED" } }),
    ]);
    if (paid + spent > 0) {
      throw new DomainError("This participant has payments or expenses on record. Reverse them before deactivating.");
    }
  }
  if (!confirmed && (await hasFinancialActivity(tripId))) {
    throw new NeedsConfirmation(
      `Money has already been recorded. ${active ? "Reactivating" : "Deactivating"} changes everyone's equal share.`,
      await rosterPreview(tripId, trip.currency, active ? 1 : -1),
    );
  }
  return db.$transaction(async (tx) => {
    const p = await tx.participant.update({ where: { id: participantId }, data: { isActive: active } });
    await writeAudit(tx, { tripId, actorId: organizerId, entityType: "Participant", entityId: p.id, action: "UPDATE", oldValue: { isActive: existing.isActive }, newValue: { isActive: active } });
    return p;
  });
}
