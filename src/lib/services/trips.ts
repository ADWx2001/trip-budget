import "server-only";
import { db } from "@/lib/db";
import { computeLedger } from "@/lib/finance/ledger";
import { formatMoney } from "@/lib/finance/format";
import type { Money } from "@/lib/finance/money";
import {
  DomainError, NeedsConfirmation, assertWritable, findOwnedTrip, hasFinancialActivity, loadLedger, writeAudit,
} from "./core";

export const DEFAULT_CATEGORIES = [
  "Accommodation", "Transport", "Fuel", "Food", "Activities", "Shopping", "Tickets", "Other",
];

export interface TripInput {
  name: string;
  destination: string;
  startDate: string;
  endDate: string;
  estimatedBudget: Money;
  currency: string;
  contributionPerPerson: Money;
}

const dateOnly = (s: string) => new Date(`${s}T00:00:00.000Z`);

export async function createTrip(organizerId: string, input: TripInput) {
  return db.$transaction(async (tx) => {
    const trip = await tx.trip.create({
      data: {
        organizerId,
        name: input.name,
        destination: input.destination,
        startDate: dateOnly(input.startDate),
        endDate: dateOnly(input.endDate),
        estimatedBudget: input.estimatedBudget,
        currency: input.currency,
        contributionPerPerson: input.contributionPerPerson,
        categories: { create: DEFAULT_CATEGORIES.map((name) => ({ name, isDefault: true })) },
      },
    });
    await writeAudit(tx, { tripId: trip.id, actorId: organizerId, entityType: "Trip", entityId: trip.id, action: "CREATE", newValue: trip });
    return trip;
  });
}

/**
 * Updates trip details. Changing the per-person contribution after money has moved
 * needs confirmation and shows a recalculation preview. History is never rewritten:
 * past payments keep their amounts; only the expected figures change.
 */
export async function updateTrip(organizerId: string, tripId: string, input: TripInput, confirmed: boolean) {
  const trip = await findOwnedTrip(tripId, organizerId);
  if (!trip) throw new DomainError("Trip not found.");
  assertWritable(trip);

  const contributionChanged = !trip.contributionPerPerson.equals(input.contributionPerPerson);
  if (contributionChanged && !confirmed && (await hasFinancialActivity(tripId))) {
    const before = await loadLedger(tripId);
    const [participants, contributions, expenses, adjustments] = await Promise.all([
      db.participant.findMany({ where: { tripId } }),
      db.contribution.findMany({ where: { tripId } }),
      db.expense.findMany({ where: { tripId } }),
      db.financialAdjustment.findMany({ where: { tripId } }),
    ]);
    const after = computeLedger({
      contributionPerPerson: input.contributionPerPerson, estimatedBudget: trip.estimatedBudget,
      participants, contributions, expenses, adjustments,
    });
    const c = trip.currency;
    throw new NeedsConfirmation("Money has already been recorded. Changing the contribution recalculates what each person owes.", [
      `Per person: ${formatMoney(trip.contributionPerPerson, c)} -> ${formatMoney(input.contributionPerPerson, c)}`,
      `Expected collection: ${formatMoney(before.expectedCollection, c)} -> ${formatMoney(after.expectedCollection, c)}`,
      `Outstanding: ${formatMoney(before.totalOutstanding, c)} -> ${formatMoney(after.totalOutstanding, c)}`,
      "Recorded payments and expenses are not changed.",
    ]);
  }

  return db.$transaction(async (tx) => {
    const updated = await tx.trip.update({
      where: { id: tripId },
      data: {
        name: input.name, destination: input.destination,
        startDate: dateOnly(input.startDate), endDate: dateOnly(input.endDate),
        estimatedBudget: input.estimatedBudget, currency: input.currency,
        contributionPerPerson: input.contributionPerPerson,
      },
    });
    await writeAudit(tx, { tripId, actorId: organizerId, entityType: "Trip", entityId: tripId, action: "UPDATE", oldValue: trip, newValue: updated });
    return updated;
  });
}

const ALLOWED: Record<string, string[]> = {
  PLANNING: ["ACTIVE", "ARCHIVED"],
  ACTIVE: ["COMPLETED", "ARCHIVED"],
  COMPLETED: ["ARCHIVED"],
  ARCHIVED: [],
};

export async function changeTripStatus(organizerId: string, tripId: string, next: "ACTIVE" | "COMPLETED" | "ARCHIVED") {
  const trip = await findOwnedTrip(tripId, organizerId);
  if (!trip) throw new DomainError("Trip not found.");
  if (!ALLOWED[trip.status].includes(next)) throw new DomainError(`A ${trip.status.toLowerCase()} trip cannot become ${next.toLowerCase()}.`);
  await db.$transaction(async (tx) => {
    await tx.trip.update({ where: { id: tripId }, data: { status: next } });
    await writeAudit(tx, { tripId, actorId: organizerId, entityType: "Trip", entityId: tripId, action: "UPDATE", oldValue: { status: trip.status }, newValue: { status: next } });
  });
}
